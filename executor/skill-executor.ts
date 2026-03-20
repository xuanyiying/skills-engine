/**
 * Skill 执行器
 * 负责执行 Skill 中的工具调用
 */

import { Injectable, Logger } from '@nestjs/common';
import { v4 as uuidv4 } from 'uuid';
import {
  RuntimeSkill,
  ToolImplementation,
  ExecutionContext,
  ExecutionResult,
  ExecutionError,
  ExecutionMetadata,
  SkillEventType,
  SkillStatus,
} from '../types';
import { SkillRegistry } from '../registry/skill-registry';
import { SkillEventBus } from '../events/skill-event-bus';

@Injectable()
export class SkillExecutor {
  private readonly logger = new Logger(SkillExecutor.name);
  private readonly executionCache = new Map<string, any>();
  private readonly runningExecutions = new Map<string, AbortController>();

  constructor(
    private readonly registry: SkillRegistry,
    private readonly eventBus: SkillEventBus,
  ) {}

  /**
   * 执行工具
   */
  async executeTool(
    toolName: string,
    params: Record<string, any>,
    parentContext?: ExecutionContext,
    options?: {
      timeout?: number;
      useCache?: boolean;
      cacheTtl?: number;
    },
  ): Promise<ExecutionResult> {
    const startTime = new Date();
    const executionId = uuidv4();

    // 查找工具所属的 Skill
    const skill = this.registry.findByToolName(toolName);
    if (!skill) {
      return this.createErrorResult(
        executionId,
        startTime,
        'TOOL_NOT_FOUND',
        `Tool '${toolName}' not found`,
      );
    }

    // 检查 Skill 状态
    if (skill.status !== SkillStatus.ACTIVE) {
      return this.createErrorResult(
        executionId,
        startTime,
        'SKILL_NOT_ACTIVE',
        `Skill '${skill.id}' is not active (status: ${skill.status})`,
      );
    }

    // 检查工具实现
    const toolImpl = skill.toolImplementations.get(toolName);
    if (!toolImpl) {
      return this.createErrorResult(
        executionId,
        startTime,
        'TOOL_NOT_IMPLEMENTED',
        `Tool '${toolName}' has no implementation in skill '${skill.id}'`,
      );
    }

    // 创建执行上下文
    const context: ExecutionContext = {
      executionId,
      userId: parentContext?.userId,
      sessionId: parentContext?.sessionId,
      startTime,
      parentContext,
      metadata: {
        skillId: skill.id,
        toolName,
        ...parentContext?.metadata,
      },
    };

    // 检查缓存
    if (options?.useCache) {
      const cacheKey = this.generateCacheKey(toolName, params);
      const cached = this.executionCache.get(cacheKey);
      if (cached) {
        this.logger.debug(`Cache hit for tool: ${toolName}`);
        return {
          success: true,
          data: cached,
          duration: Date.now() - startTime.getTime(),
          metadata: this.createMetadata(context, skill, startTime),
        };
      }
    }

    // 创建 AbortController 用于超时控制
    const abortController = new AbortController();
    this.runningExecutions.set(executionId, abortController);

    try {
      // 设置超时
      const timeout = options?.timeout || 30000;
      const timeoutId = setTimeout(() => {
        abortController.abort();
      }, timeout);

      // 执行工具
      this.logger.debug(`Executing tool: ${toolName} (execution: ${executionId})`);

      const result = await Promise.race([
        toolImpl(params, context),
        new Promise<never>((_, reject) => {
          abortController.signal.addEventListener('abort', () => {
            reject(new Error(`Execution timeout after ${timeout}ms`));
          });
        }),
      ]);

      clearTimeout(timeoutId);

      const endTime = new Date();
      const duration = endTime.getTime() - startTime.getTime();

      // 缓存结果
      if (options?.useCache) {
        const cacheKey = this.generateCacheKey(toolName, params);
        this.executionCache.set(cacheKey, result);

        // 设置缓存过期
        if (options.cacheTtl) {
          setTimeout(() => {
            this.executionCache.delete(cacheKey);
          }, options.cacheTtl);
        }
      }

      // 发布成功事件
      this.eventBus.emit(
        this.eventBus.createEvent(SkillEventType.EXECUTED, skill.id, {
          toolName,
          executionId,
          duration,
        }),
      );

      this.logger.debug(`Tool executed successfully: ${toolName} (${duration}ms)`);

      return {
        success: true,
        data: result,
        duration,
        metadata: this.createMetadata(context, skill, startTime, endTime),
      };
    } catch (error) {
      const endTime = new Date();
      const duration = endTime.getTime() - startTime.getTime();

      // 发布失败事件
      this.eventBus.emit(
        this.eventBus.createEvent(
          SkillEventType.FAILED,
          skill.id,
          { toolName, executionId, duration },
          error instanceof Error ? error : new Error(String(error)),
        ),
      );

      this.logger.error(`Tool execution failed: ${toolName}`, error);

      return {
        success: false,
        error: this.createExecutionError(error),
        duration,
        metadata: this.createMetadata(context, skill, startTime, endTime),
      };
    } finally {
      this.runningExecutions.delete(executionId);
    }
  }

  /**
   * 批量执行工具
   */
  async executeTools(
    executions: Array<{
      toolName: string;
      params: Record<string, any>;
    }>,
    parentContext?: ExecutionContext,
    options?: {
      timeout?: number;
      useCache?: boolean;
      concurrency?: number;
    },
  ): Promise<ExecutionResult[]> {
    const concurrency = options?.concurrency || 5;

    // 使用并发控制
    const results: ExecutionResult[] = [];
    const executing: Promise<void>[] = [];

    for (const { toolName, params } of executions) {
      const promise = this.executeTool(toolName, params, parentContext, options).then(
        (result) => {
          results.push(result);
        },
      );

      executing.push(promise);

      // 控制并发数
      if (executing.length >= concurrency) {
        await Promise.race(executing);
        executing.splice(
          0,
          executing.length,
          ...executing.filter((p) => p !== promise),
        );
      }
    }

    await Promise.all(executing);

    return results;
  }

  /**
   * 执行 Skill 的系统提示词
   * 用于获取 Skill 的上下文信息
   */
  async executeSkillPrompt(
    skillId: string,
    userInput: string,
    parentContext?: ExecutionContext,
  ): Promise<ExecutionResult<string>> {
    const skill = this.registry.get(skillId);

    if (!skill) {
      return {
        success: false,
        error: {
          code: 'SKILL_NOT_FOUND',
          message: `Skill '${skillId}' not found`,
        },
        duration: 0,
      };
    }

    const startTime = new Date();
    const executionId = uuidv4();

    // 构建完整的提示词
    const systemPrompt = this.buildSystemPrompt(skill);

    // 这里可以调用 AI 服务
    // 简化版本：直接返回系统提示词
    const result = {
      systemPrompt,
      userInput,
      skillInfo: {
        id: skill.id,
        name: skill.name,
        description: skill.description,
        tools: skill.tools?.map((t) => t.name) || [],
      },
    };

    const duration = Date.now() - startTime.getTime();

    return {
      success: true,
      data: JSON.stringify(result),
      duration,
      metadata: {
        toolName: 'skill-prompt',
        skillId,
        executionId,
        startTime,
        endTime: new Date(),
      },
    };
  }

  /**
   * 取消执行
   */
  cancelExecution(executionId: string): boolean {
    const controller = this.runningExecutions.get(executionId);
    if (controller) {
      controller.abort();
      this.runningExecutions.delete(executionId);
      this.logger.debug(`Execution cancelled: ${executionId}`);
      return true;
    }
    return false;
  }

  /**
   * 获取正在执行的列表
   */
  getRunningExecutions(): string[] {
    return Array.from(this.runningExecutions.keys());
  }

  /**
   * 清空缓存
   */
  clearCache(): void {
    this.executionCache.clear();
    this.logger.debug('Execution cache cleared');
  }

  /**
   * 生成缓存键
   */
  private generateCacheKey(toolName: string, params: Record<string, any>): string {
    const paramsHash = JSON.stringify(params);
    return `${toolName}:${paramsHash}`;
  }

  /**
   * 创建错误结果
   */
  private createErrorResult(
    executionId: string,
    startTime: Date,
    code: string,
    message: string,
  ): ExecutionResult {
    return {
      success: false,
      error: { code, message },
      duration: Date.now() - startTime.getTime(),
      metadata: {
        toolName: 'unknown',
        skillId: 'unknown',
        executionId,
        startTime,
        endTime: new Date(),
      },
    };
  }

  /**
   * 创建执行错误
   */
  private createExecutionError(error: unknown): ExecutionError {
    if (error instanceof Error) {
      return {
        code: 'EXECUTION_ERROR',
        message: error.message,
        stack: error.stack,
      };
    }
    return {
      code: 'UNKNOWN_ERROR',
      message: String(error),
    };
  }

  /**
   * 创建执行元数据
   */
  private createMetadata(
    context: ExecutionContext,
    skill: RuntimeSkill,
    startTime: Date,
    endTime?: Date,
  ): ExecutionMetadata {
    return {
      toolName: context.metadata?.toolName || 'unknown',
      skillId: skill.id,
      executionId: context.executionId,
      startTime,
      endTime: endTime || new Date(),
    };
  }

  /**
   * 构建系统提示词
   */
  private buildSystemPrompt(skill: RuntimeSkill): string {
    const parts: string[] = [];

    // Skill 基本信息
    parts.push(`# ${skill.name}`);
    parts.push('');
    parts.push(skill.description);
    parts.push('');

    // 系统提示词
    if (skill.systemPrompt) {
      parts.push('## Instructions');
      parts.push(skill.systemPrompt);
      parts.push('');
    }

    // 可用工具
    if (skill.tools && skill.tools.length > 0) {
      parts.push('## Available Tools');
      parts.push('');

      for (const tool of skill.tools) {
        parts.push(`### ${tool.name}`);
        parts.push(tool.description);
        parts.push('');
        parts.push('Parameters:');
        parts.push('```json');
        parts.push(JSON.stringify(tool.parameters, null, 2));
        parts.push('```');
        parts.push('');
      }
    }

    // 示例
    if (skill.examples && skill.examples.length > 0) {
      parts.push('## Examples');
      parts.push('');

      for (const example of skill.examples) {
        parts.push(`Input: ${example.input}`);
        parts.push(`Output: ${example.output}`);
        if (example.description) {
          parts.push(`Note: ${example.description}`);
        }
        parts.push('');
      }
    }

    return parts.join('\n');
  }
}
