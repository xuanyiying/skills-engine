/**
 * 文件系统 Skill 加载器
 * 支持从 Markdown、YAML、JSON 文件加载 Skill 定义
 */

import { Injectable, Logger } from '@nestjs/common';
import * as fs from 'fs/promises';
import * as path from 'path';
import * as yaml from 'js-yaml';
import {
    ISkillLoader,
    ValidationResult,
    ValidationError,
    ValidationWarning,
} from './skill-loader.interface';
import {
    SkillDefinition,
    LoadOptions,
    SkillSource,
    SkillSourceType,
    ToolDefinition,
    SkillExample,
} from '../types';

@Injectable()
export class FileSkillLoader implements ISkillLoader {
    private readonly logger = new Logger(FileSkillLoader.name);

    canHandle(source: SkillSource): boolean {
        return source.type === SkillSourceType.FILE;
    }

    async load(
        source: SkillSource,
        options?: LoadOptions,
    ): Promise<SkillDefinition> {
        const filePath = source.location;

        this.logger.debug(`Loading skill from file: ${filePath}`);

        // 检查文件是否存在
        try {
            await fs.access(filePath);
        } catch {
            throw new Error(`Skill file not found: ${filePath}`);
        }

        // 读取文件内容
        const content = await fs.readFile(filePath, 'utf-8');
        const ext = path.extname(filePath).toLowerCase();

        // 根据文件扩展名解析
        let definition: SkillDefinition;
        switch (ext) {
            case '.md':
                definition = this.parseMarkdown(content, filePath);
                break;
            case '.yaml':
            case '.yml':
                definition = this.parseYaml(content, filePath);
                break;
            case '.json':
                definition = this.parseJson(content, filePath);
                break;
            default:
                throw new Error(`Unsupported skill file format: ${ext}`);
        }

        // 验证
        if (options?.validate !== false) {
            const validation = this.validate(definition);
            if (!validation.valid) {
                const errors = validation.errors.map((e) => `${e.field}: ${e.message}`).join(', ');
                throw new Error(`Skill validation failed: ${errors}`);
            }
            if (validation.warnings.length > 0) {
                for (const warning of validation.warnings) {
                    this.logger.warn(`Skill ${definition.id}: ${warning.message}`);
                }
            }
        }

        return definition;
    }

    async loadMany(
        sources: SkillSource[],
        options?: LoadOptions,
    ): Promise<SkillDefinition[]> {
        const definitions: SkillDefinition[] = [];

        for (const source of sources) {
            if (this.canHandle(source)) {
                try {
                    const definition = await this.load(source, options);
                    definitions.push(definition);
                } catch (err) {
                    this.logger.error(`Failed to load skill from ${source.location}:`, err);
                    if (options?.forceReload) {
                        throw err;
                    }
                }
            }
        }

        return definitions;
    }

    validate(definition: SkillDefinition): ValidationResult {
        const errors: ValidationError[] = [];
        const warnings: ValidationWarning[] = [];

        // 必填字段验证
        if (!definition.id) {
            errors.push({ field: 'id', message: 'Skill ID is required', code: 'MISSING_ID' });
        }
        if (!definition.name) {
            errors.push({ field: 'name', message: 'Skill name is required', code: 'MISSING_NAME' });
        }
        if (!definition.description) {
            warnings.push({
                field: 'description',
                message: 'Skill description is recommended',
                suggestion: 'Add a description to help users understand the skill',
            });
        }

        // ID 格式验证
        if (definition.id && !/^[a-z0-9-]+$/.test(definition.id)) {
            errors.push({
                field: 'id',
                message: 'Skill ID must be lowercase alphanumeric with hyphens only',
                code: 'INVALID_ID_FORMAT',
            });
        }

        // 工具定义验证
        if (definition.tools) {
            for (const tool of definition.tools) {
                if (!tool.name) {
                    errors.push({
                        field: 'tools.name',
                        message: 'Tool name is required',
                        code: 'MISSING_TOOL_NAME',
                    });
                }
                if (!tool.description) {
                    warnings.push({
                        field: `tools.${tool.name}.description`,
                        message: `Tool ${tool.name} should have a description`,
                    });
                }
            }
        }

        return {
            valid: errors.length === 0,
            errors,
            warnings,
        };
    }

    /**
     * 解析 Markdown 格式的 Skill
     */
    private parseMarkdown(content: string, filePath: string): SkillDefinition {
        const sections = this.parseMarkdownSections(content);
        const fileName = path.basename(filePath, '.md');

        return {
            id: sections.id || fileName,
            name: sections.name || fileName,
            description: sections.description || '',
            version: sections.version || '1.0.0',
            author: sections.author,
            tags: sections.tags ? sections.tags.split(',').map((t) => t.trim()) : [],
            systemPrompt: sections.systemPrompt || sections.prompt || '',
            tools: this.parseToolsSection(sections.tools),
            examples: this.parseExamplesSection(sections.examples),
            metadata: sections.metadata ? JSON.parse(sections.metadata) : {},
        };
    }

    /**
     * 解析 Markdown 章节
     */
    private parseMarkdownSections(content: string): Record<string, string> {
        const sections: Record<string, string> = {};
        const lines = content.split('\n');
        let currentSection = '';
        let currentContent: string[] = [];

        for (const line of lines) {
            const headerMatch = line.match(/^#+\s+(.+)$/);

            if (headerMatch) {
                if (currentSection && currentContent.length > 0) {
                    sections[this.normalizeSectionName(currentSection)] = currentContent
                        .join('\n')
                        .trim();
                }
                currentSection = headerMatch[1];
                currentContent = [];
            } else {
                currentContent.push(line);
            }
        }

        if (currentSection && currentContent.length > 0) {
            sections[this.normalizeSectionName(currentSection)] = currentContent
                .join('\n')
                .trim();
        }

        return sections;
    }

    /**
     * 标准化章节名称
     */
    private normalizeSectionName(name: string): string {
        const normalized = name.toLowerCase().replace(/[^a-z0-9]/g, '');

        const mappings: Record<string, string> = {
            id: 'id',
            name: 'name',
            description: 'description',
            version: 'version',
            author: 'author',
            tags: 'tags',
            systemprompt: 'systemPrompt',
            prompt: 'prompt',
            system: 'systemPrompt',
            tools: 'tools',
            tool: 'tools',
            examples: 'examples',
            example: 'examples',
            metadata: 'metadata',
        };

        return mappings[normalized] || normalized;
    }

    /**
     * 解析工具章节
     */
    private parseToolsSection(content: string | undefined): ToolDefinition[] | undefined {
        if (!content) return undefined;

        try {
            // 尝试解析 YAML 格式的工具定义
            const parsed = yaml.load(content);
            if (Array.isArray(parsed)) {
                return parsed as ToolDefinition[];
            }
        } catch {
            // 如果不是 YAML，尝试解析自定义格式
            return this.parseCustomToolFormat(content);
        }

        return undefined;
    }

    /**
     * 解析自定义工具格式
     */
    private parseCustomToolFormat(content: string): ToolDefinition[] {
        const tools: ToolDefinition[] = [];
        const toolBlocks = content.split(/(?=###\s+)/);

        for (const block of toolBlocks) {
            const nameMatch = block.match(/###\s+(.+)/);
            if (nameMatch) {
                const name = nameMatch[1].trim();
                const descMatch = block.match(/\*\*Description:\*\*\s*(.+)/);
                const paramsMatch = block.match(/```yaml\n([\s\S]+?)```/);

                tools.push({
                    name,
                    description: descMatch ? descMatch[1].trim() : '',
                    parameters: paramsMatch
                        ? (yaml.load(paramsMatch[1]) as any)
                        : { type: 'object', properties: {} },
                });
            }
        }

        return tools;
    }

    /**
     * 解析示例章节
     */
    private parseExamplesSection(content: string | undefined): SkillExample[] | undefined {
        if (!content) return undefined;

        try {
            const parsed = yaml.load(content);
            if (Array.isArray(parsed)) {
                return parsed as SkillExample[];
            }
        } catch {
            // 解析自定义格式
            const examples: SkillExample[] = [];
            const blocks = content.split(/(?=####\s+)/);

            for (const block of blocks) {
                const inputMatch = block.match(/\*\*Input:\*\*\s*```\n?([\s\S]*?)```/);
                const outputMatch = block.match(/\*\*Output:\*\*\s*```\n?([\s\S]*?)```/);

                if (inputMatch || outputMatch) {
                    examples.push({
                        input: inputMatch ? inputMatch[1].trim() : '',
                        output: outputMatch ? outputMatch[1].trim() : '',
                    });
                }
            }

            return examples.length > 0 ? examples : undefined;
        }

        return undefined;
    }

    /**
     * 解析 YAML 格式的 Skill
     */
    private parseYaml(content: string, filePath: string): SkillDefinition {
        const parsed = yaml.load(content) as SkillDefinition;
        const fileName = path.basename(filePath, path.extname(filePath));

        return {
            ...parsed,
            id: parsed.id || fileName,
        };
    }

    /**
     * 解析 JSON 格式的 Skill
     */
    private parseJson(content: string, filePath: string): SkillDefinition {
        const parsed = JSON.parse(content) as SkillDefinition;
        const fileName = path.basename(filePath, '.json');

        return {
            ...parsed,
            id: parsed.id || fileName,
        };
    }

    /**
     * 扫描目录加载所有 Skills
     */
    async loadFromDirectory(
        dirPath: string,
        options?: LoadOptions,
    ): Promise<SkillDefinition[]> {
        try {
            await fs.access(dirPath);
        } catch {
            this.logger.warn(`Skills directory not found: ${dirPath}`);
            return [];
        }

        const files = await fs.readdir(dirPath);
        const skillFiles = files.filter((f) =>
            ['.md', '.yaml', '.yml', '.json'].some((ext) => f.endsWith(ext)),
        );

        const sources: SkillSource[] = skillFiles.map((file) => ({
            type: SkillSourceType.FILE,
            location: path.join(dirPath, file),
        }));

        return this.loadMany(sources, options);
    }
}
