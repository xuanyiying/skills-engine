/**
 * Skill 管理器
 * 整合加载器、注册中心和执行器，提供统一的 Skill 管理接口
 * 支持热重载、依赖管理、生命周期管理
 */

import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { Observable, interval } from 'rxjs';
import * as fs from 'fs/promises';
import * as path from 'path';
import {
  SkillDefinition,
  RuntimeSkill,
  SkillStatus,
  SkillSource,
  SkillSourceType,
  LoadOptions,
  SkillsEngineConfig,
  SkillFilter,
  ExecutionContext,
  ExecutionResult,
  ToolImplementation,
  SkillContext,
  SkillEvent,
  SkillEventType,
} from '../types';
import { SkillRegistry } from '../registry/skill-registry';
import { SkillExecutor } from '../executor/skill-executor';
import { SkillEventBus } from '../events/skill-event-bus';
import { FileSkillLoader } from '../loaders/file-skill-loader';

@Injectable()
export class SkillManager implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SkillManager.name);
  private readonly config: SkillsEngineConfig;
  private readonly fileWatcher = new Map<string, number>(); // filePath -> lastModified
  private hotReloadSubscription?: any;

  constructor(
    private readonly registry: SkillRegistry,
    private readonly executor: SkillExecutor,
    private readonly eventBus: SkillEventBus,
    private readonly fileLoader: FileSkillLoader,
    config?: SkillsEngineConfig,
  ) {
    this.config = {
      defaultSkillsDir: './skills',
      hotReload: false,
      hotReloadInterval: 5000,
      maxConcurrentExecutions: 10,
      defaultExecutionTimeout: 30000,
      enableCache: true,
      cacheTtl: 60000,
      ...config,
    };
  }

  /**
   * 模块初始化
   */
  async onModuleInit(): Promise<void> {
    this.logger.log('SkillManager initialized');

    // 启动热重载
    if (this.config.hotReload) {
      this.startHotReload();
    }
  }

  /**
   * 模块销毁
   */
  async onModuleDestroy(): Promise<void> {
    this.stopHotReload();
    this.registry.clear();
    this.logger.log('SkillManager destroyed');
  }

  // ==================== 加载和注册 ====================

  /**
   * 从文件加载并注册 Skill
   */
  async loadFromFile(
    filePath: string,
    toolImplementations?: Map<string, ToolImplementation>,
    options?: LoadOptions,
  ): Promise<RuntimeSkill> {
    const source: SkillSource = {
      type: SkillSourceType.FILE,
      location: filePath,
    };

    const definition = await this.fileLoader.load(source, options);
    return this.register(definition, toolImplementations, options);
  }

  /**
   * 从目录批量加载 Skills
   */
  async loadFromDirectory(
    dirPath: string = this.config.defaultSkillsDir!,
    toolImplementationsMap?: Map<string, Map<string, ToolImplementation>>,
    options?: LoadOptions,
  ): Promise<RuntimeSkill[]> {
    const definitions = await this.fileLoader.loadFromDirectory(dirPath, options);
    const runtimeSkills: RuntimeSkill[] = [];

    for (const definition of definitions) {
      try {
        const tools = toolImplementationsMap?.get(definition.id);
        const skill = await this.register(definition, tools, options);
        runtimeSkills.push(skill);
      } catch (err) {
        this.logger.error(`Failed to register skill ${definition.id}:`, err);
        if (options?.forceReload) {
          throw err;
        }
      }
    }

    return runtimeSkills;
  }

  /**
   * 注册 Skill
   */
  async register(
    definition: SkillDefinition,
    toolImplementations?: Map<string, ToolImplementation>,
    options?: LoadOptions,
  ): Promise<RuntimeSkill> {
    // 检查依赖
    if (definition.metadata?.dependencies) {
      for (const depId of definition.metadata.dependencies) {
        if (!this.registry.has(depId)) {
          throw new Error(
            `Skill '${definition.id}' depends on '${depId}' which is not registered`,
          );
        }
      }
    }

    // 注册到注册中心
    const context: SkillContext = {
      config: definition.metadata?.config,
      dependencies: definition.metadata?.dependencies,
      sharedData: new Map(),
    };

    const skill = this.registry.register(definition, toolImplementations, context);

    // 自动激活
    if (options?.autoActivate !== false) {
      this.registry.activate(definition.id);
    }

    // 记录文件修改时间（用于热重载）
    if (this.config.hotReload) {
      await this.recordFileModification(definition.id);
    }

    return skill;
  }

  /**
   * 重新加载 Skill
   */
  async reload(skillId: string): Promise<RuntimeSkill> {
    const existingSkill = this.registry.get(skillId);
    if (!existingSkill) {
      throw new Error(`Skill not found: ${skillId}`);
    }

    // 保存当前状态
    const wasActive = existingSkill.status === SkillStatus.ACTIVE;
    const toolImplementations = existingSkill.toolImplementations;

    // 找到原始文件路径
    const filePath = await this.findSkillFile(skillId);
    if (!filePath) {
      throw new Error(`Cannot find source file for skill: ${skillId}`);
    }

    // 卸载旧版本
    this.registry.unregister(skillId);

    // 重新加载
    const skill = await this.loadFromFile(filePath, toolImplementations, {
      autoActivate: wasActive,
    });

    this.eventBus.emit(
      this.eventBus.createEvent(SkillEventType.RELOADED, skillId),
    );

    this.logger.log(`Skill reloaded: ${skillId}`);

    return skill;
  }

  /**
   * 卸载 Skill
   */
  async unload(skillId: string): Promise<boolean> {
    // 检查是否有其他 Skill 依赖它
    const dependents = this.findDependents(skillId);
    if (dependents.length > 0) {
      throw new Error(
        `Cannot unload skill '${skillId}': it is required by [${dependents.join(', ')}]`,
      );
    }

    return this.registry.unregister(skillId);
  }

  // ==================== 执行 ====================

  /**
   * 执行工具
   */
  async executeTool(
    toolName: string,
    params: Record<string, any>,
    context?: Partial<ExecutionContext>,
  ): Promise<ExecutionResult> {
    const parentContext: ExecutionContext | undefined = context
      ? {
          executionId: context.executionId || '',
          userId: context.userId,
          sessionId: context.sessionId,
          startTime: context.startTime || new Date(),
          parentContext: context.parentContext,
          metadata: context.metadata,
        }
      : undefined;

    return this.executor.executeTool(toolName, params, parentContext, {
      timeout: this.config.defaultExecutionTimeout,
      useCache: this.config.enableCache,
      cacheTtl: this.config.cacheTtl,
    });
  }

  /**
   * 批量执行工具
   */
  async executeTools(
    executions: Array<{
      toolName: string;
      params: Record<string, any>;
    }>,
    context?: Partial<ExecutionContext>,
  ): Promise<ExecutionResult[]> {
    const parentContext: ExecutionContext | undefined = context
      ? {
          executionId: context.executionId || '',
          userId: context.userId,
          sessionId: context.sessionId,
          startTime: context.startTime || new Date(),
          parentContext: context.parentContext,
          metadata: context.metadata,
        }
      : undefined;

    return this.executor.executeTools(executions, parentContext, {
      timeout: this.config.defaultExecutionTimeout,
      useCache: this.config.enableCache,
      concurrency: this.config.maxConcurrentExecutions,
    });
  }

  /**
   * 获取 Skill 的系统提示词
   */
  async getSkillPrompt(skillId: string, userInput: string): Promise<ExecutionResult<string>> {
    return this.executor.executeSkillPrompt(skillId, userInput);
  }

  // ==================== 查询 ====================

  /**
   * 获取 Skill
   */
  getSkill(skillId: string): RuntimeSkill | undefined {
    return this.registry.get(skillId);
  }

  /**
   * 获取所有 Skills
   */
  getAllSkills(): RuntimeSkill[] {
    return this.registry.getAll();
  }

  /**
   * 过滤查询 Skills
   */
  filterSkills(filter: SkillFilter): RuntimeSkill[] {
    return this.registry.filter(filter);
  }

  /**
   * 查找依赖某个 Skill 的所有 Skills
   */
  findDependents(skillId: string): string[] {
    const dependents: string[] = [];

    for (const skill of this.registry.getAll()) {
      if (skill.context?.dependencies?.includes(skillId)) {
        dependents.push(skill.id);
      }
    }

    return dependents;
  }

  /**
   * 获取统计信息
   */
  getStats() {
    return this.registry.getStats();
  }

  // ==================== 事件 ====================

  /**
   * 订阅事件
   */
  onEvent(type: SkillEventType, listener: (event: SkillEvent) => void): () => void {
    return this.eventBus.on(type, listener);
  }

  /**
   * 获取事件流
   */
  getEventStream(type?: SkillEventType): Observable<SkillEvent> {
    return this.eventBus.stream(type);
  }

  // ==================== 热重载 ====================

  /**
   * 启动热重载
   */
  startHotReload(): void {
    if (this.hotReloadSubscription) {
      return;
    }

    this.logger.log(`Starting hot reload (interval: ${this.config.hotReloadInterval}ms)`);

    this.hotReloadSubscription = interval(this.config.hotReloadInterval!).subscribe(() => {
      this.checkForChanges();
    });
  }

  /**
   * 停止热重载
   */
  stopHotReload(): void {
    if (this.hotReloadSubscription) {
      this.hotReloadSubscription.unsubscribe();
      this.hotReloadSubscription = undefined;
      this.logger.log('Hot reload stopped');
    }
  }

  /**
   * 检查文件变更
   */
  private async checkForChanges(): Promise<void> {
    for (const [skillId, lastModified] of this.fileWatcher) {
      try {
        const filePath = await this.findSkillFile(skillId);
        if (!filePath) continue;

        const stats = await fs.stat(filePath);
        const currentModified = stats.mtime.getTime();

        if (currentModified > lastModified) {
          this.logger.log(`Detected change in skill: ${skillId}`);
          await this.reload(skillId);
          this.fileWatcher.set(skillId, currentModified);
        }
      } catch (err) {
        this.logger.error(`Error checking skill ${skillId}:`, err);
      }
    }
  }

  /**
   * 记录文件修改时间
   */
  private async recordFileModification(skillId: string): Promise<void> {
    const filePath = await this.findSkillFile(skillId);
    if (filePath) {
      try {
        const stats = await fs.stat(filePath);
        this.fileWatcher.set(skillId, stats.mtime.getTime());
      } catch {
        // 忽略错误
      }
    }
  }

  /**
   * 查找 Skill 文件路径
   */
  private async findSkillFile(skillId: string): Promise<string | null> {
    const dirPath = this.config.defaultSkillsDir!;
    const extensions = ['.md', '.yaml', '.yml', '.json'];

    for (const ext of extensions) {
      const filePath = path.join(dirPath, `${skillId}${ext}`);
      try {
        await fs.access(filePath);
        return filePath;
      } catch {
        // 文件不存在，继续尝试
      }
    }

    return null;
  }
}
