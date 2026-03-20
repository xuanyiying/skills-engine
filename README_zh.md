# Skills Engine

一个模块化的 AI Agent 技能管理系统，支持加载、注册、执行和卸载各种技能（Skills）。

[English](./README.md) | [中文](./README_zh.md)

## 特性

- **多格式支持** - 支持从 Markdown、YAML、JSON 文件加载 Skill 定义
- **生命周期管理** - 完整的 Skill 注册、激活、禁用、卸载流程
- **工具执行引擎** - 支持缓存、超时、并发控制的工具执行
- **事件驱动** - 发布/订阅 Skill 生命周期事件
- **热重载** - 支持文件变更自动重载
- **依赖管理** - Skill 之间的依赖关系管理
- **NestJS 集成** - 提供完整的 NestJS 模块支持

## 安装

```bash
npm install skills-engine
```

或从 GitHub 安装：

```bash
npm install github:xuanyiying/skills-engine
```

## 快速开始

### 1. 在 NestJS 中注册模块

```typescript
import { Module } from '@nestjs/common';
import { SkillsEngineModule } from 'skills-engine';

@Module({
  imports: [
    SkillsEngineModule.register({
      isGlobal: true,
      config: {
        defaultSkillsDir: './skills',
        hotReload: true,
        hotReloadInterval: 5000,
        defaultExecutionTimeout: 30000,
        enableCache: true,
      },
    }),
  ],
})
export class AppModule {}
```

### 2. 创建 Skill 文件

**skills/api-design.md:**

```markdown
# API Design

## id
api-design

## description
RESTful API 设计最佳实践

## systemPrompt
你是一位 API 设计专家...

## tools
### design-endpoint

**Description:** 设计新的 API 端点

```yaml
type: object
properties:
  resource:
    type: string
    description: 资源名称
```

## examples
#### Input:
{"resource": "users"}

#### Output:
{"endpoints": [...]}
```

### 3. 加载和使用 Skill

```typescript
import { SkillManager } from 'skills-engine';

@Injectable()
export class MyService {
  constructor(private skillManager: SkillManager) {}

  async onModuleInit() {
    // 加载目录中的所有 Skills
    await this.skillManager.loadFromDirectory();

    // 或加载单个 Skill
    await this.skillManager.loadFromFile('./skills/api-design.yaml');
  }

  async executeSkill() {
    // 执行工具
    const result = await this.skillManager.executeTool('design-endpoint', {
      resource: 'users',
      operations: ['create', 'read'],
    });

    console.log(result.data);
  }
}
```

### 4. 实现工具逻辑

```typescript
import { ToolImplementation } from 'skills-engine';

// 创建工具实现
const designEndpointTool: ToolImplementation = async (params, context) => {
  const { resource, operations } = params;

  const endpoints = operations.map((op: string) => {
    switch (op) {
      case 'create':
        return { method: 'POST', path: `/${resource}` };
      case 'read':
        return { method: 'GET', path: `/${resource}/{id}` };
      default:
        return null;
    }
  });

  return { endpoints };
};

// 注册时提供实现
const tools = new Map();
tools.set('design-endpoint', designEndpointTool);

await skillManager.register(skillDefinition, tools);
```

### 5. 订阅事件

```typescript
import { SkillEventType } from 'skills-engine';

@Injectable()
export class MonitoringService implements OnModuleInit {
  constructor(private skillManager: SkillManager) {}

  onModuleInit() {
    // 订阅所有执行事件
    const unsubscribe = this.skillManager.onEvent(
      SkillEventType.EXECUTED,
      (event) => {
        console.log(`Skill ${event.skillId} executed`, event.payload);
      },
    );

    // 订阅错误事件
    this.skillManager.onEvent(SkillEventType.FAILED, (event) => {
      console.error(`Skill ${event.skillId} failed`, event.error);
    });
  }
}
```

## 架构设计

```
┌─────────────────────────────────────────────────────────────────┐
│                     Skills Engine                                │
├─────────────────────────────────────────────────────────────────┤
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐          │
│  │   Loader     │  │   Registry   │  │   Executor   │          │
│  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘          │
│         │                 │                 │                   │
│         ▼                 ▼                 ▼                   │
│  ┌──────────────────────────────────────────────────────┐      │
│  │              Skill Store                              │      │
│  │  ┌─────────┐ ┌─────────┐ ┌─────────┐ ┌─────────┐      │      │
│  │  │ Skill A │ │ Skill B │ │ Skill C │ │ Skill D │      │      │
│  │  └─────────┘ └─────────┘ └─────────┘ └─────────┘      │      │
│  └──────────────────────────────────────────────────────┘      │
│         │                 │                 │                   │
│         ▼                 ▼                 ▼                   │
│  ┌──────────────────────────────────────────────────────┐      │
│  │              Event Bus                                 │      │
│  │   loaded │ registered │ executed │ failed │ unloaded │      │
│  └──────────────────────────────────────────────────────┘      │
└─────────────────────────────────────────────────────────────────┘
```

## 核心组件

| 组件 | 描述 |
|------|------|
| **SkillLoader** | 从文件加载 Skill 定义（支持 .md/.yaml/.json） |
| **SkillRegistry** | 管理 Skill 的生命周期 |
| **SkillExecutor** | 执行 Skill 中的工具调用 |
| **SkillEventBus** | 发布/订阅 Skill 事件 |
| **SkillManager** | 整合所有组件，提供统一 API |

## API 参考

### SkillManager

| 方法 | 描述 |
|------|------|
| `loadFromFile(path)` | 从文件加载 Skill |
| `loadFromDirectory(dir?)` | 从目录批量加载 Skills |
| `register(definition, tools?)` | 注册 Skill |
| `reload(skillId)` | 热重载 Skill |
| `unload(skillId)` | 卸载 Skill |
| `executeTool(name, params)` | 执行工具 |
| `getSkill(id)` | 获取 Skill |
| `getAllSkills()` | 获取所有 Skills |
| `filterSkills(filter)` | 过滤查询 |
| `getStats()` | 获取统计信息 |
| `onEvent(type, listener)` | 订阅事件 |

### SkillEventType

```typescript
enum SkillEventType {
  LOADED = 'skill:loaded',
  REGISTERED = 'skill:registered',
  ACTIVATED = 'skill:activated',
  DISABLED = 'skill:disabled',
  EXECUTED = 'skill:executed',
  FAILED = 'skill:failed',
  UNLOADED = 'skill:unloaded',
  RELOADED = 'skill:reloaded',
}
```

## 配置选项

```typescript
interface SkillsEngineConfig {
  /** 默认 Skill 目录 */
  defaultSkillsDir?: string;

  /** 是否启用热重载 */
  hotReload?: boolean;

  /** 热重载检查间隔（毫秒） */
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
```

## 文件结构

```
src/
├── types.ts                      # 核心类型定义
├── index.ts                       # 统一导出
├── skills-engine.module.ts        # NestJS 模块
├── events/
│   └── skill-event-bus.ts         # 事件总线
├── executor/
│   └── skill-executor.ts          # 执行器
├── loaders/
│   ├── skill-loader.interface.ts  # 加载器接口
│   └── file-skill-loader.ts       # 文件加载器
├── manager/
│   └── skill-manager.ts          # 管理器
└── registry/
    └── skill-registry.ts          # 注册中心
```

## License

MIT
