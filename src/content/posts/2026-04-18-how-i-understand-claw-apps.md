---
title: "关于 OpenClaw 的个人思考"
excerpt: "OpenClaw 类产品的出圈，核心在产品形态顺应了现有即时通讯入口，将 Token 输出转化为可感知的自动化生产力。"
date: 2026-04-18 00:10:00 +0800
categories:
  - Essays
tags:
  - Agent
  - OpenClaw
  - Hermes
  - AI
---

**OpenClaw 类产品的破圈，关键在于产品交互形态顺应了用户既有习惯，将 Token 输出转化为可感知的自动化生产力，其次才是模型与上下文工程达到了可用门槛。**

此前大众对大模型的主要认知是聊天助手（Chatbot）：擅长文本摘要、信息检索与文案生成。尽管能力出众，但交互始终停留在“被动问答”的顾问角色。

OpenClaw 这类产品的分水岭在于：它将模型能力推进到了“代理执行”层面，通过工具调度替用户完成端到端的具体操作。这种转变带来了类似早期 Vibe Coding 的冲击——系统从提供建议的语言界面，转变为可交付结果的数字劳动接口。

## 顺应既有入口的产品形态

[OpenClaw 官方文档](https://docs.openclaw.ai/) 强调其跨渠道连接、多模型接入与技能扩展能力。但从产品工程角度看，决定其传播效率的核心是将 Agent 挂载到了用户已有的日常沟通入口（如各类即时通讯客户端）。

技术产品走向日常生产，降低迁移成本往往比单点性能突破更为关键。OpenClaw 没有强推全新的交互界面，而是把自动化逻辑注入用户高频停留的应用场景中，从而降低了使用门槛。

对于大众用户而言，只要系统能够顺畅接入已有工作流并产出可验证的确定性结果，即便底层模型仍有脆弱性，也能展现出明显的实用价值。

## 开源角色扮演社区的先验探索：SillyTavern

在许多被称为“Agent 新范式”的技术点上，开源的角色扮演（RP）社区早已积累了大量上下文工程经验。例如 [SillyTavern](https://docs.sillytavern.app/) 早在小上下文模型阶段，便系统性探索了世界书（[World Info/Lorebooks](https://docs.sillytavern.app/usage/core-concepts/worldinfo/)）、关键词注入、分层记忆与动态摘要技术（[Smart Context](https://docs.sillytavern.app/extensions/smart-context/)、[Summarize](https://docs.sillytavern.app/extensions/summarize/)）。

这些机制本质上都在解决同一个问题：在模型容量和窗口有限的前提下，如何维持跨轮次的一致性并控制召回噪声。

SillyTavern 的技术沉淀未能引发工业级讨论，主因在于其应用场景长期局限在个人娱乐领域，缺乏与生产力工作流及商业价值的连接。这表明技术机制的工程实现与产品化破圈之间，存在显著的场景壁垒。

## 上下文管理与技能沉淀

能够承载生产任务的前提，是模型指令遵循能力和上下文工程跨过了基础可用线。

在生产力场景下，Agent 的上下文结构与娱乐系统存在本质区别：它需要严格的逻辑一致性、确定性流程约束与工具接口规范。`Code Agent` 的成熟正是得益于代码天然具备强类型与明确执行边界。

在此背景下，`Skill` 机制成为关键抽象：它将一次性的交互过程，沉淀为具备确定调用规范的结构化能力单元，使执行经验得以在后续会话中复用。

## 从人工定义到经验演化：Hermes Agent

OpenClaw 的 Skill 机制主要依赖外部显式定义；而 Nous Research 的 [Hermes Agent](https://github.com/NousResearch/hermes-agent) 则尝试让系统基于运行反馈自动提炼和更新 Skill。

Hermes 明确将系统设计为：在使用中归纳技能、更新技能定义，并在跨会话中检索历史经验。系统开始尝试对会话过程中的有效操作进行模式识别并持久化为可复用组件，使经验积累具备了工程化的闭环路径。

类 Claw 应用的竞争焦点，正逐步从单纯的“工具调用”转向“技能沉淀与经验复用”的工程实现。

## 总结

1. OpenClaw 的突破首先体现在产品分发与交互形态上，通过嵌入已有即时通讯入口降低了使用成本；
2. SillyTavern 等社区早期实践证明，上下文分层与结构化召回早已具备成熟思路，工程落地的关键在于切入严肃生产力场景；
3. 从 OpenClaw 到 Hermes 的演进路径显示，后续竞争力正逐步从单纯依赖底座模型性能，转向对上下文拓扑、技能持久化与经验复用的系统工程能力。

## 参考资料

- [OpenClaw 官方文档](https://docs.openclaw.ai/)
- [OpenClaw Skills 文档](https://docs.openclaw.ai/tools/skills)
- [OpenClaw ClawHub 文档](https://docs.openclaw.ai/tools/clawhub)
- [OpenClaw AGENTS.default](https://docs.openclaw.ai/AGENTS.default)
- [SillyTavern World Info 文档](https://docs.sillytavern.app/usage/core-concepts/worldinfo/)
- [SillyTavern Smart Context 文档](https://docs.sillytavern.app/extensions/smart-context/)
- [SillyTavern Summarize 文档](https://docs.sillytavern.app/extensions/summarize/)
- [Hermes Agent GitHub 仓库](https://github.com/NousResearch/hermes-agent)
