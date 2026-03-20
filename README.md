# Skills Engine 使用文档

## 概述

Skills Engine 是一个模块化的技能管理系统，用于加载、注册、执行和卸载各种技能（Skills）。它设计用于扩展 AI Agent 的能力，使其能够在特定领域提供专业的帮助。

## 架构设计

```
┌─────────────────────────────────────────────────────────────────┐
│                     Skills Engine（技能引擎）                     │
├─────────────────────────────────────────────────────────────────┤
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐          │
│  │   Loader     │  │   Registry   │  │   Executor   │          │
│  │  （加载器）   │  │  （注册中心） │  │  （执行器）   │          │
│  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘          │
│         │                 │                 │                   │
│         ▼                 ▼                 ▼                   │
│  ┌──────────────────────────────────────────────────────┐      │
│  │              Skill Store（技能存储）                   │      │
│  │  ┌─────────┐ ┌─────────┐ ┌─────────┐ ┌─────────┐    │      │
│  │  │ Skill A │ │ Skill B │ │ Skill C │ │ Skill D │    │      │
│  │  └─────────┘ └─────────┘ └─────────┘ └─────────┘    │      │
│  └──────────────────────────────────────────────────────┘      │
│         │                 │                 │                   │
│         ▼                 ▼                 ▼                   │
│  ┌──────────────────────────────────────────────────────┐      │
│  │              Event Bus（事件总线）                     │      │
│  │   loaded │ registered │ executed │ failed │ unloaded │      │
│  └──────────────────────────────────────────────────────┘      │
└─────────────────────────────────────────────────────────────────┘
```

## 核心组件

### 1. SkillLoader（加载器）

负责从各种来源加载 Skill 定义：

- **FileSkillLoader** - 从文件系统加载（支持 Markdown、YAML、JSON）
- 可扩展的接口设计，支持自定义加载器

**支持的文件格式：**

```markdown
# Skill Name

## id
skill-id

## description
Skill 描述

## systemPrompt
系统提示词...

## tools
### tool-name
**Description:** 工具描述

```yaml
type: object
properties:
  param1:
    type: string
    description: 参数描述
```

## examples
#### Input:
example input

#### Output:
example output
```

### 2. SkillRegistry（注册中心）

管理 Skill 的生命周期：

- **注册** - 将 Skill 添加到管理系统
- **激活** - 使 Skill 可用
- **禁用** - 临时禁用 Skill
- **卸载** - 移除 Skill
- **查询** - 按 ID、工具名、标签等查找 Skill

### 3. SkillExecutor（执行器）

负责执行 Skill 中的工具：

- 单工具执行
- 批量执行（带并发控制）
- 执行缓存
- 超时控制
- 错误处理

### 4. SkillEventBus（事件总线）

发布/订阅 Skill 生命周期事件：

- `skill:loaded` - Skill 加载完成
- `skill:registered` - Skill 注册完成
- `skill:activated` - Skill 激活
- `skill:disabled` - Skill 禁用
- `skill:executed` - Skill 执行完成
- `skill:failed` - Skill 执行失败
- `skill:unloaded` - Skill 卸载
- `skill:reloaded` - Skill 热重载

### 5. SkillManager（管理器）

整合所有组件，提供统一的接口：

- 统一的生命周期管理
- 热重载支持
- 依赖管理
- 配置管理

## 快速开始

### 1. 在 NestJS 中注册模块

```typescript
import { Module } from '@nestjs/common';
import { SkillsEngineModule } from './skills-engine';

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
import { SkillManager } from './skills-engine';

@Injectable()
export class MyService {
  constructor(private skillManager: SkillManager) {}

  async onModuleInit() {
    // 加载目录中的所有 Skills
    await this.skillManager.loadFromDirectory();

    // 或者加载单个 Skill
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
import { ToolImplementation } from './skills-engine';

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
import { SkillEventType } from './skills-engine';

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

### SkillRegistry

| 方法 | 描述 |
|------|------|
| `register(definition, tools?)` | 注册 Skill |
| `activate(id)` | 激活 Skill |
| `disable(id)` | 禁用 Skill |
| `unregister(id)` | 卸载 Skill |
| `get(id)` | 获取 Skill |
| `has(id)` | 检查是否存在 |
| `findByToolName(name)` | 通过工具名查找 |
| `getStats()` | 获取统计信息 |

### SkillExecutor

| 方法 | 描述 |
|------|------|
| `executeTool(name, params, context?)` | 执行工具 |
| `executeTools(executions, context?)` | 批量执行 |
| `cancelExecution(id)` | 取消执行 |
| `clearCache()` | 清空缓存 |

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
src/skills-engine/
├── types.ts                      # 类型定义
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
│   └── skill-manager.ts           # 管理器
└── registry/
    └── skill-registry.ts          # 注册中心
```
