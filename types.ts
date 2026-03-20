/**
 * Skills Engine - 类型定义
 * 定义 Skill 引擎的核心接口和类型
 */

// ==================== Skill 定义类型 ====================

/**
 * Skill 定义接口
 * 描述一个技能的基本信息
 */
export interface SkillDefinition {
  /** Skill 唯一标识 */
  id: string;
  /** Skill 名称 */
  name: string;
  /** Skill 描述 */
  description: string;
  /** Skill 版本 */
  version: string;
  /** Skill 作者 */
  author?: string;
  /** Skill 分类标签 */
  tags?: string[];
  /** 系统提示词（注入到 AI 上下文） */
  systemPrompt?: string;
  /** Skill 包含的工具定义 */
  tools?: ToolDefinition[];
  /** 使用示例 */
  examples?: SkillExample[];
  /** 元数据 */
  metadata?: Record<string, any>;
}

/**
 * 工具定义接口
 */
export interface ToolDefinition {
  /** 工具名称 */
  name: string;
  /** 工具描述 */
  description: string;
  /** 参数定义 */
  parameters: ParameterSchema;
  /** 是否需要确认 */
  requireConfirmation?: boolean;
}

/**
 * 参数模式定义
 */
export interface ParameterSchema {
  /** 参数类型 */
  type: 'object';
  /** 参数属性定义 */
  properties: Record<string, ParameterProperty>;
  /** 必需参数列表 */
  required?: string[];
}

/**
 * 参数属性定义
 */
export interface ParameterProperty {
  /** 参数类型 */
  type: 'string' | 'number' | 'boolean' | 'object' | 'array';
  /** 参数描述 */
  description: string;
  /** 默认值 */
  default?: any;
  /** 枚举值 */
  enum?: any[];
  /** 数组项类型 */
  items?: ParameterProperty;
}

/**
 * Skill 使用示例
 */
export interface SkillExample {
  /** 输入示例 */
  input: string;
  /** 输出示例 */
  output: string;
  /** 说明 */
  description?: string;
}

// ==================== Skill 运行时类型 ====================

/**
 * 运行时 Skill 接口
 * 包含可执行的工具实现
 */
export interface RuntimeSkill extends SkillDefinition {
  /** Skill 状态 */
  status: SkillStatus;
  /** 加载时间 */
  loadedAt: Date;
  /** 工具实现映射 */
  toolImplementations: Map<string, ToolImplementation>;
  /** 执行上下文 */
  context?: SkillContext;
}

/**
 * Skill 状态枚举
 */
export enum SkillStatus {
  /** 已加载但未激活 */
  LOADED = 'loaded',
  /** 已注册并可用 */
  ACTIVE = 'active',
  /** 已禁用 */
  DISABLED = 'disabled',
  /** 加载失败 */
  ERROR = 'error',
  /** 正在卸载 */
  UNLOADING = 'unloading',
}

/**
 * 工具实现函数类型
 */
export type ToolImplementation = (
  params: Record<string, any>,
  context: ExecutionContext,
) => Promise<any>;

/**
 * Skill 上下文
 */
export interface SkillContext {
  /** Skill 配置 */
  config?: Record<string, any>;
  /** 依赖的 Skill */
  dependencies?: string[];
  /** 共享数据 */
  sharedData?: Map<string, any>;
}

/**
 * 执行上下文
 */
export interface ExecutionContext {
  /** 执行 ID */
  executionId: string;
  /** 用户 ID */
  userId?: string;
  /** 会话 ID */
  sessionId?: string;
  /** 执行开始时间 */
  startTime: Date;
  /** 父级上下文 */
  parentContext?: ExecutionContext;
  /** 元数据 */
  metadata?: Record<string, any>;
}

// ==================== 事件类型 ====================

/**
 * Skill 事件类型
 */
export enum SkillEventType {
  LOADED = 'skill:loaded',
  REGISTERED = 'skill:registered',
  ACTIVATED = 'skill:activated',
  DISABLED = 'skill:disabled',
  EXECUTED = 'skill:executed',
  FAILED = 'skill:failed',
  UNLOADED = 'skill:unloaded',
  RELOADED = 'skill:reloaded',
}

/**
 * Skill 事件接口
 */
export interface SkillEvent {
  type: SkillEventType;
  skillId: string;
  timestamp: Date;
  payload?: any;
  error?: Error;
}

/**
 * Skill 事件监听器
 */
export type SkillEventListener = (event: SkillEvent) => void | Promise<void>;

// ==================== 加载器类型 ====================

/**
 * Skill 源类型
 */
export enum SkillSourceType {
  FILE = 'file',
  URL = 'url',
  DATABASE = 'database',
  MEMORY = 'memory',
}

/**
 * Skill 源配置
 */
export interface SkillSource {
  type: SkillSourceType;
  location: string;
  options?: Record<string, any>;
}

/**
 * 加载选项
 */
export interface LoadOptions {
  /** 是否自动激活 */
  autoActivate?: boolean;
  /** 强制重新加载 */
  forceReload?: boolean;
  /** 验证 Skill */
  validate?: boolean;
  /** 超时时间（毫秒） */
  timeout?: number;
}

// ==================== 执行结果类型 ====================

/**
 * 执行结果接口
 */
export interface ExecutionResult<T = any> {
  /** 是否成功 */
  success: boolean;
  /** 执行结果数据 */
  data?: T;
  /** 错误信息 */
  error?: ExecutionError;
  /** 执行耗时（毫秒） */
  duration: number;
  /** 执行元数据 */
  metadata?: ExecutionMetadata;
}

/**
 * 执行错误
 */
export interface ExecutionError {
  code: string;
  message: string;
  details?: any;
  stack?: string;
}

/**
 * 执行元数据
 */
export interface ExecutionMetadata {
  toolName: string;
  skillId: string;
  executionId: string;
  startTime: Date;
  endTime: Date;
}

// ==================== 配置类型 ====================

/**
 * Skills 引擎配置
 */
export interface SkillsEngineConfig {
  /** 默认 Skill 目录 */
  defaultSkillsDir?: string;
  /** 是否启用热重载 */
  hotReload?: boolean;
  /** 热重载间隔（毫秒） */
  hotReloadInterval?: number;
  /** 最大并发执行数 */
  maxConcurrentExecutions?: number;
  /** 默认执行超时（毫秒） */
  defaultExecutionTimeout?: number;
  /** 是否启用缓存 */
  enableCache?: boolean;
  /** 缓存 TTL（毫秒） */
  cacheTtl?: number;
}

/**
 * Skill 过滤器
 */
export interface SkillFilter {
  status?: SkillStatus;
  tags?: string[];
  author?: string;
  search?: string;
}
