/**
 * Skill 加载器接口
 * 定义 Skill 加载器的契约
 */

import { SkillDefinition, LoadOptions, SkillSource } from '../types';

export interface ISkillLoader {
  /**
   * 检查是否支持该来源类型
   */
  canHandle(source: SkillSource): boolean;

  /**
   * 从来源加载 Skill
   */
  load(source: SkillSource, options?: LoadOptions): Promise<SkillDefinition>;

  /**
   * 批量加载 Skills
   */
  loadMany(sources: SkillSource[], options?: LoadOptions): Promise<SkillDefinition[]>;

  /**
   * 验证 Skill 定义是否有效
   */
  validate(definition: SkillDefinition): ValidationResult;
}

/**
 * 验证结果
 */
export interface ValidationResult {
  valid: boolean;
  errors: ValidationError[];
  warnings: ValidationWarning[];
}

/**
 * 验证错误
 */
export interface ValidationError {
  field: string;
  message: string;
  code: string;
}

/**
 * 验证警告
 */
export interface ValidationWarning {
  field: string;
  message: string;
  suggestion?: string;
}
