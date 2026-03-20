# Skills Engine

A modular skill management system for AI Agents, supporting loading, registering, executing, and unloading various skills.

[English](./README.md) | [中文](./README_zh.md)

## Features

- **Multi-format Support** - Load Skill definitions from Markdown, YAML, JSON files
- **Lifecycle Management** - Complete Skill lifecycle: register, activate, disable, unload
- **Tool Execution Engine** - Tool execution with caching, timeout, and concurrency control
- **Event-Driven** - Publish/subscribe Skill lifecycle events
- **Hot Reload** - Automatic reload on file changes
- **Dependency Management** - Manage dependencies between Skills
- **NestJS Integration** - Complete NestJS module support

## Installation

```bash
npm install skills-engine
```

Or install from GitHub:

```bash
npm install github:xuanyiying/skills-engine
```

## Quick Start

### 1. Register Module in NestJS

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

### 2. Create Skill File

**skills/api-design.md:**

```markdown
# API Design

## id
api-design

## description
RESTful API design best practices

## systemPrompt
You are an API design expert...

## tools
### design-endpoint

**Description:** Design new API endpoints

```yaml
type: object
properties:
  resource:
    type: string
    description: Resource name
```

## examples
#### Input:
{"resource": "users"}

#### Output:
{"endpoints": [...]}
```

### 3. Load and Use Skill

```typescript
import { SkillManager } from 'skills-engine';

@Injectable()
export class MyService {
  constructor(private skillManager: SkillManager) {}

  async onModuleInit() {
    // Load all Skills from directory
    await this.skillManager.loadFromDirectory();

    // Or load a single Skill
    await this.skillManager.loadFromFile('./skills/api-design.yaml');
  }

  async executeSkill() {
    // Execute tool
    const result = await this.skillManager.executeTool('design-endpoint', {
      resource: 'users',
      operations: ['create', 'read'],
    });

    console.log(result.data);
  }
}
```

### 4. Implement Tool Logic

```typescript
import { ToolImplementation } from 'skills-engine';

// Create tool implementation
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

// Register with implementations
const tools = new Map();
tools.set('design-endpoint', designEndpointTool);

await skillManager.register(skillDefinition, tools);
```

### 5. Subscribe to Events

```typescript
import { SkillEventType } from 'skills-engine';

@Injectable()
export class MonitoringService implements OnModuleInit {
  constructor(private skillManager: SkillManager) {}

  onModuleInit() {
    // Subscribe to all execution events
    const unsubscribe = this.skillManager.onEvent(
      SkillEventType.EXECUTED,
      (event) => {
        console.log(`Skill ${event.skillId} executed`, event.payload);
      },
    );

    // Subscribe to error events
    this.skillManager.onEvent(SkillEventType.FAILED, (event) => {
      console.error(`Skill ${event.skillId} failed`, event.error);
    });
  }
}
```

## Architecture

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

## Core Components

| Component | Description |
|-----------|-------------|
| **SkillLoader** | Load Skill definitions from files (.md/.yaml/.json) |
| **SkillRegistry** | Manage Skill lifecycle |
| **SkillExecutor** | Execute tools within Skills |
| **SkillEventBus** | Publish/subscribe Skill events |
| **SkillManager** | Integrate all components, provide unified API |

## API Reference

### SkillManager

| Method | Description |
|--------|-------------|
| `loadFromFile(path)` | Load Skill from file |
| `loadFromDirectory(dir?)` | Load Skills from directory in batch |
| `register(definition, tools?)` | Register Skill |
| `reload(skillId)` | Hot reload Skill |
| `unload(skillId)` | Unload Skill |
| `executeTool(name, params)` | Execute tool |
| `getSkill(id)` | Get Skill |
| `getAllSkills()` | Get all Skills |
| `filterSkills(filter)` | Filter Skills |
| `getStats()` | Get statistics |
| `onEvent(type, listener)` | Subscribe to events |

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

## Configuration Options

```typescript
interface SkillsEngineConfig {
  /** Default Skills directory */
  defaultSkillsDir?: string;

  /** Enable hot reload */
  hotReload?: boolean;

  /** Hot reload check interval (ms) */
  hotReloadInterval?: number;

  /** Max concurrent executions */
  maxConcurrentExecutions?: number;

  /** Default execution timeout (ms) */
  defaultExecutionTimeout?: number;

  /** Enable caching */
  enableCache?: boolean;

  /** Cache TTL (ms) */
  cacheTtl?: number;
}
```

## File Structure

```
src/
├── types.ts                      # Core type definitions
├── index.ts                       # Unified exports
├── skills-engine.module.ts        # NestJS module
├── events/
│   └── skill-event-bus.ts         # Event bus
├── executor/
│   └── skill-executor.ts          # Executor
├── loaders/
│   ├── skill-loader.interface.ts  # Loader interface
│   └── file-skill-loader.ts       # File loader
├── manager/
│   └── skill-manager.ts            # Manager
└── registry/
    └── skill-registry.ts          # Registry
```

## License

MIT
