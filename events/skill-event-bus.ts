/**
 * Skill 事件总线
 * 管理 Skill 生命周期事件的发布和订阅
 */

import { Injectable, Logger } from '@nestjs/common';
import { Subject, Observable, filter } from 'rxjs';
import { SkillEvent, SkillEventType, SkillEventListener } from '../types';

@Injectable()
export class SkillEventBus {
  private readonly logger = new Logger(SkillEventBus.name);
  private readonly eventSubject = new Subject<SkillEvent>();
  private readonly listeners = new Map<SkillEventType, Set<SkillEventListener>>();

  /**
   * 发布事件
   */
  emit(event: SkillEvent): void {
    this.logger.debug(`Emitting event: ${event.type} for skill: ${event.skillId}`);
    
    // 发送到 RxJS Subject
    this.eventSubject.next(event);
    
    // 调用注册的监听器
    const typeListeners = this.listeners.get(event.type);
    if (typeListeners) {
      for (const listener of typeListeners) {
        try {
          const result = listener(event);
          if (result instanceof Promise) {
            result.catch(err => {
              this.logger.error(`Async listener error for ${event.type}:`, err);
            });
          }
        } catch (err) {
          this.logger.error(`Listener error for ${event.type}:`, err);
        }
      }
    }
  }

  /**
   * 订阅特定类型的事件
   */
  on(type: SkillEventType, listener: SkillEventListener): () => void {
    if (!this.listeners.has(type)) {
      this.listeners.set(type, new Set());
    }
    
    this.listeners.get(type)!.add(listener);
    
    // 返回取消订阅函数
    return () => {
      this.listeners.get(type)?.delete(listener);
    };
  }

  /**
   * 订阅所有事件
   */
  onAny(listener: SkillEventListener): () => void {
    const subscription = this.eventSubject.subscribe({
      next: (event) => {
        try {
          const result = listener(event);
          if (result instanceof Promise) {
            result.catch(err => {
              this.logger.error(`Any listener error:`, err);
            });
          }
        } catch (err) {
          this.logger.error(`Any listener error:`, err);
        }
      },
    });
    
    return () => subscription.unsubscribe();
  }

  /**
   * 获取特定类型的事件流
   */
  stream(type?: SkillEventType): Observable<SkillEvent> {
    if (type) {
      return this.eventSubject.pipe(
        filter(event => event.type === type)
      );
    }
    return this.eventSubject.asObservable();
  }

  /**
   * 订阅一次性事件
   */
  once(type: SkillEventType, listener: SkillEventListener): void {
    const unsubscribe = this.on(type, (event) => {
      unsubscribe();
      listener(event);
    });
  }

  /**
   * 移除所有监听器
   */
  removeAllListeners(type?: SkillEventType): void {
    if (type) {
      this.listeners.delete(type);
    } else {
      this.listeners.clear();
    }
  }

  /**
   * 获取监听器数量
   */
  listenerCount(type?: SkillEventType): number {
    if (type) {
      return this.listeners.get(type)?.size || 0;
    }
    
    let total = 0;
    for (const listeners of this.listeners.values()) {
      total += listeners.size;
    }
    return total;
  }

  /**
   * 创建事件对象
   */
  createEvent(
    type: SkillEventType,
    skillId: string,
    payload?: any,
    error?: Error,
  ): SkillEvent {
    return {
      type,
      skillId,
      timestamp: new Date(),
      payload,
      error,
    };
  }
}
