/**
 * Skills Engine 模块
 * NestJS 模块定义
 */

import { Module, DynamicModule, Provider, Global } from '@nestjs/common';
import { SkillsEngineConfig } from './types';
import { SkillRegistry } from './registry/skill-registry';
import { SkillExecutor } from './executor/skill-executor';
import { SkillEventBus } from './events/skill-event-bus';
import { SkillManager } from './manager/skill-manager';
import { FileSkillLoader } from './loaders/file-skill-loader';

// 配置令牌
export const SKILLS_ENGINE_CONFIG = Symbol('SKILLS_ENGINE_CONFIG');

/**
 * Skills Engine 模块选项
 */
export interface SkillsEngineModuleOptions {
  /** 是否全局模块 */
  isGlobal?: boolean;
  /** Skills 引擎配置 */
  config?: SkillsEngineConfig;
}

@Module({})
export class SkillsEngineModule {
  /**
   * 注册 Skills Engine 模块
   */
  static register(options: SkillsEngineModuleOptions = {}): DynamicModule {
    const configProvider: Provider = {
      provide: SKILLS_ENGINE_CONFIG,
      useValue: options.config || {},
    };

    const module: DynamicModule = {
      module: SkillsEngineModule,
      providers: [
        configProvider,
        SkillEventBus,
        SkillRegistry,
        SkillExecutor,
        FileSkillLoader,
        SkillManager,
      ],
      exports: [SkillManager, SkillRegistry, SkillExecutor, SkillEventBus],
    };

    if (options.isGlobal) {
      module.global = true;
    }

    return module;
  }

  /**
   * 异步注册 Skills Engine 模块
   */
  static registerAsync(options: {
    isGlobal?: boolean;
    useFactory: (...args: any[]) => Promise<SkillsEngineConfig> | SkillsEngineConfig;
    inject?: any[];
  }): DynamicModule {
    const configProvider: Provider = {
      provide: SKILLS_ENGINE_CONFIG,
      useFactory: options.useFactory,
      inject: options.inject || [],
    };

    const module: DynamicModule = {
      module: SkillsEngineModule,
      providers: [
        configProvider,
        SkillEventBus,
        SkillRegistry,
        SkillExecutor,
        FileSkillLoader,
        SkillManager,
      ],
      exports: [SkillManager, SkillRegistry, SkillExecutor, SkillEventBus],
    };

    if (options.isGlobal) {
      module.global = true;
    }

    return module;
  }
}
