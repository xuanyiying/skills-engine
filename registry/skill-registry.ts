/**
 * Skill 注册中心
 * 管理 Skill 的生命周期：注册、查询、更新、卸载
 */

import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import {
  RuntimeSkill,
  SkillDefinition,
  SkillStatus,
  SkillFilter,
  SkillEventType,
  ToolImplementation,
  SkillContext,
} from '../types';
import { SkillEventBus } from '../events/skill-event-bus';

@Injectable()
export class SkillRegistry implements OnModuleDestroy {
  private readonly logger = new Logger(SkillRegistry.name);
  private readonly skills = new Map<string, RuntimeSkill>();
  private readonly toolIndex = new Map<string, string>(); // toolName -> skillId

  constructor(private readonly eventBus: SkillEventBus) {}

  /**
   * 注册 Skill
   */
  register(
    definition: SkillDefinition,
    toolImplementations?: Map<string, ToolImplementation>,
    context?: SkillContext,
  ): RuntimeSkill {
    // 检查是否已存在
    if (this.skills.has(definition.id)) {
      throw new Error(`Skill with id '${definition.id}' is already registered`);
    }

    // 检查工具名称冲突
    if (definition.tools) {
      for (const tool of definition.tools) {
        if (this.toolIndex.has(tool.name)) {
          const existingSkillId = this.toolIndex.get(tool.name);
          throw new Error(
            `Tool '${tool.name}' is already registered by skill '${existingSkillId}'`,
          );
        }
      }
    }

    // 创建运行时 Skill
    const runtimeSkill: RuntimeSkill = {
      ...definition,
      status: SkillStatus.LOADED,
      loadedAt: new Date(),
      toolImplementations: toolImplementations || new Map(),
      context,
    };

    // 存储 Skill
    this.skills.set(definition.id, runtimeSkill);

    // 索引工具
    if (definition.tools) {
      for (const tool of definition.tools) {
        this.toolIndex.set(tool.name, definition.id);
      }
    }

    // 发布事件
    this.eventBus.emit(
      this.eventBus.createEvent(SkillEventType.REGISTERED, definition.id, {
        name: definition.name,
        toolCount: definition.tools?.length || 0,
      }),
    );

    this.logger.log(`Skill registered: ${definition.id} (${definition.name})`);

    return runtimeSkill;
  }

  /**
   * 激活 Skill
   */
  activate(skillId: string): RuntimeSkill {
    const skill = this.getOrThrow(skillId);

    if (skill.status === SkillStatus.ACTIVE) {
      this.logger.warn(`Skill ${skillId} is already active`);
      return skill;
    }

    if (skill.status === SkillStatus.ERROR) {
      throw new Error(`Cannot activate skill ${skillId}: it has error status`);
    }

    skill.status = SkillStatus.ACTIVE;

    this.eventBus.emit(
      this.eventBus.createEvent(SkillEventType.ACTIVATED, skillId),
    );

    this.logger.log(`Skill activated: ${skillId}`);

    return skill;
  }

  /**
   * 禁用 Skill
   */
  disable(skillId: string): RuntimeSkill {
    const skill = this.getOrThrow(skillId);

    skill.status = SkillStatus.DISABLED;

    this.eventBus.emit(
      this.eventBus.createEvent(SkillEventType.DISABLED, skillId),
    );

    this.logger.log(`Skill disabled: ${skillId}`);

    return skill;
  }

  /**
   * 更新 Skill
   */
  update(
    skillId: string,
    updates: Partial<SkillDefinition>,
    toolImplementations?: Map<string, ToolImplementation>,
  ): RuntimeSkill {
    const skill = this.getOrThrow(skillId);

    // 更新定义
    Object.assign(skill, updates);

    // 更新工具实现
    if (toolImplementations) {
      skill.toolImplementations = toolImplementations;
    }

    this.logger.log(`Skill updated: ${skillId}`);

    return skill;
  }

  /**
   * 卸载 Skill
   */
  unregister(skillId: string): boolean {
    const skill = this.skills.get(skillId);

    if (!skill) {
      return false;
    }

    // 更新状态
    skill.status = SkillStatus.UNLOADING;

    // 移除工具索引
    if (skill.tools) {
      for (const tool of skill.tools) {
        this.toolIndex.delete(tool.name);
      }
    }

    // 移除 Skill
    this.skills.delete(skillId);

    // 发布事件
    this.eventBus.emit(
      this.eventBus.createEvent(SkillEventType.UNLOADED, skillId),
    );

    this.logger.log(`Skill unregistered: ${skillId}`);

    return true;
  }

  /**
   * 获取 Skill
   */
  get(skillId: string): RuntimeSkill | undefined {
    return this.skills.get(skillId);
  }

  /**
   * 获取 Skill（不存在则抛出错误）
   */
  getOrThrow(skillId: string): RuntimeSkill {
    const skill = this.skills.get(skillId);
    if (!skill) {
      throw new Error(`Skill not found: ${skillId}`);
    }
    return skill;
  }

  /**
   * 根据工具名查找 Skill
   */
  findByToolName(toolName: string): RuntimeSkill | undefined {
    const skillId = this.toolIndex.get(toolName);
    if (skillId) {
      return this.skills.get(skillId);
    }
    return undefined;
  }

  /**
   * 获取所有 Skills
   */
  getAll(): RuntimeSkill[] {
    return Array.from(this.skills.values());
  }

  /**
   * 过滤查询 Skills
   */
  filter(filter: SkillFilter): RuntimeSkill[] {
    return this.getAll().filter((skill) => {
      // 状态过滤
      if (filter.status && skill.status !== filter.status) {
        return false;
      }

      // 标签过滤
      if (filter.tags && filter.tags.length > 0) {
        if (!skill.tags?.some((tag) => filter.tags!.includes(tag))) {
          return false;
        }
      }

      // 作者过滤
      if (filter.author && skill.author !== filter.author) {
        return false;
      }

      // 搜索过滤
      if (filter.search) {
        const search = filter.search.toLowerCase();
        const searchable = `${skill.name} ${skill.description} ${skill.id}`.toLowerCase();
        if (!searchable.includes(search)) {
          return false;
        }
      }

      return true;
    });
  }

  /**
   * 检查 Skill 是否存在
   */
  has(skillId: string): boolean {
    return this.skills.has(skillId);
  }

  /**
   * 检查工具是否已注册
   */
  hasTool(toolName: string): boolean {
    return this.toolIndex.has(toolName);
  }

  /**
   * 获取工具所属的 Skill ID
   */
  getToolOwner(toolName: string): string | undefined {
    return this.toolIndex.get(toolName);
  }

  /**
   * 获取所有工具名列表
   */
  getAllToolNames(): string[] {
    return Array.from(this.toolIndex.keys());
  }

  /**
   * 获取统计信息
   */
  getStats(): {
    totalSkills: number;
    activeSkills: number;
    disabledSkills: number;
    errorSkills: number;
    totalTools: number;
  } {
    const allSkills = this.getAll();

    return {
      totalSkills: allSkills.length,
      activeSkills: allSkills.filter((s) => s.status === SkillStatus.ACTIVE).length,
      disabledSkills: allSkills.filter((s) => s.status === SkillStatus.DISABLED).length,
      errorSkills: allSkills.filter((s) => s.status === SkillStatus.ERROR).length,
      totalTools: this.toolIndex.size,
    };
  }

  /**
   * 清空所有 Skills
   */
  clear(): void {
    for (const skillId of this.skills.keys()) {
      this.unregister(skillId);
    }
  }

  /**
   * 模块销毁时清理
   */
  onModuleDestroy(): void {
    this.clear();
  }
}
