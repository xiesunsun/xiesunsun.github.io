---
title: "Agent Harness 是建立在 LLM 缺陷之上的补偿"
excerpt: "Agent Harness 的很多设计，本质上是在补偿当前 LLM 的缺陷。看一个时代的 Harness，也是在看这个时代的模型周围还需要哪些脚手架。"
date: 2026-08-31 12:00:00 +0800
categories:
  - Essays
tags:
  - Agent
  - Harness
  - Context
  - LLM
  - Runtime
---

Agent Harness 的很多设计，本质上是在补偿当前 LLM 的缺陷。

今天一个成熟的 Agent，模型外面已经长出了 Context Management、Compaction、Memory、Tool Runtime、Planning、Subagent、Sandbox 等一整套结构。其中有些属于真实系统必须存在的边界，比如权限、持久化和执行环境；还有相当一部分，更像围绕当前模型能力搭起来的脚手架。

过去几年，这些脚手架也一直在移动。

最早让模型稳定输出 JSON，需要 Prompt 约束、Parser 和 Retry。后来有了 Function Calling、JSON Mode，再到 Structured Outputs，一部分原本位于应用层的工作进入了模型训练和 constrained decoding。Tool Use 也经历了类似的变化：ReAct 时代需要用 `Thought → Action → Observation` 教模型如何与工具交互，今天 Tool Calling 已经成为模型接口和 Post-training 的一部分。

这条路径还在继续。过去由 Harness 完成的 Tool Retrieval，开始进入模型与 API 的能力边界；早期依赖模型重新总结 History 的 Compaction，也开始出现模型和 API 原生支持。

可以先把这条演化路径记下来：

$$
\text{Model Deficiency}
\rightarrow
\text{Harness Compensation}
\rightarrow
\text{Internalization}
$$

后面还会回到它。

Context Engineering 是观察这种关系很好的入口。

Manus 曾总结过六条 Context Engineering 原则：围绕 KV Cache 设计；Mask, Don't Remove；把文件系统当作 Context；通过 Recitation 操纵注意力；保留错误尝试；以及 Don't Get Few-Shotted。

把这六条原则放回 Agent Loop 中，会发现它们处理的并不是六个零散的工程问题。每一条背后，都能找到一个模型目前还处理得不够好的地方。

---

## Context 的第一个缺陷，是它太贵了

Agent 的调用方式天然会放大 Prefill。

一次普通聊天可能只有几轮请求。Agent 则会带着一份越来越长的 History，反复调用同一个模型。第 \(t\) 轮和第 \(t+1\) 轮之间，新增内容可能只有刚执行完的一小段 Tool Result：

$$
C_{t+1}=C_t+\Delta_t
$$

真正大的部分，是那个一遍遍出现的 \(C_t\)。

这也是 KV Cache 对 Agent 尤其重要的原因。只要上一轮 Prompt 是下一轮 Prompt 的精确前缀，推理服务就有机会复用已经完成的计算。Codex 的工程博客甚至把这一点写进了 Agent Loop 的设计原则：旧 Prompt 被刻意保持为新 Prompt 的 exact prefix；静态内容放前面，可变内容追加到后面。OpenAI 还列出了一些真实踩过的坑——中途改变 Tool List、Model、Sandbox Configuration、Approval Mode、Working Directory，都可能造成 Cache Miss；早期 MCP 支持甚至曾因为工具枚举顺序不稳定而破坏缓存。

Manus 的第一条原则“围绕 KV Cache 设计”，处理的正是这个限制。

它的第二条 **Mask, Don't Remove** 也应该放在这里理解。

假设 Agent 同时拥有 Browser、Shell、File 等几组工具。进入浏览阶段以后，最自然的想法是把暂时不能使用的 Shell 工具从 Tool Schema 中删掉；进入代码阶段，再换成另一套工具。

模型看到的动作空间会更干净，Prompt Prefix 也会跟着变化。

Tool Definitions 通常位于 Context 前部。只要这里发生改变，后面大量原本可以复用的前缀都会受到影响。还有一个更细微的问题：History 里可能已经出现过某个 Tool Call，而当前 Tool Schema 却突然不再包含这个工具。对于模型来说，它读到的是一段世界规则发生过变化的历史。

Manus 因而尽量保持工具定义稳定，把“工具存在”和“工具此刻可用”拆开。前者进入稳定 Context，后者交给 Harness 的状态机和解码约束控制。

Hermes 在 Memory 上用了非常相似的思路。

`MEMORY.md` 和 `USER.md` 会在 Session 开始时形成一个 frozen snapshot，进入 System Prompt。运行过程中，Agent 仍然可以更新这两个文件，修改会立即写入磁盘，但当前 Session 里的 System Prompt 不会同步变化。Hermes 文档明确说明，这么做是为了保护 LLM Prefix Cache。

这里逐渐形成了一个很朴素的 Harness 习惯：

稳定的东西尽量不要动；频繁变化的状态尽量往后放。

它没有什么漂亮的算法名字，却直接来自 LLM 当前的推理形态。Context 对模型来说既是语义输入，也是计算对象。

解决了计算成本以后，另一个问题很快出现。

有些信息明明还在 Context 里，Agent 却开始表现得像没有看到它。

---

## Context 的第二个缺陷，是“在里面”和“用得到”之间有距离

长 Context 很容易给人一种错觉：只要信息还没有被截断，模型就还“记得”。

Agent Loop 会不断挑战这个假设。

任务刚开始时，用户的 Goal、Constraint、Acceptance Criteria 都很靠近当前生成位置。随后 Search Result、Shell Output、文件内容、Tool Call 一轮轮追加进来，最初的任务信息逐渐沉到 Context 中间。

文本并没有消失。

它对后续行为的影响却可能开始变弱。

Lost in the Middle 对这个现象做过很直接的实验：相关信息位于长上下文不同位置时，模型使用它的能力并不均匀。这里牵涉长上下文训练、位置表征和 Attention Pattern 等多方面因素，单独归因给某一种 Attention 机制并不严谨。对于 Harness 来说，现象本身已经足够重要：

$$
\text{Information exists}
\quad\not\Rightarrow\quad
\text{Information remains accessible}
$$

Manus 的 **Recitation** 正是在弥补这种可访问性的衰减。

它会维护 `todo.md`，并让 Agent 在工作过程中不断读取和更新它。Todo 明明已经存在于 History，仍然要一次次重新进入 Context。每次读写，都会把当前 Goal、Plan、剩余任务重新送到模型的近端。

这里的“记忆”其实没有发生变化。变化的是信息的位置和显著性。

Claude Code 的项目 Context 也能看到类似思想。`CLAUDE.md` 用来保存项目架构、约束和工作方式，并在 Session 中进入模型上下文。Anthropic 对长期 Agent 的建议同样反复强调 Compaction、Note-taking、External Memory 和 Subagent：重要状态不能单纯依赖一条越来越长的 Conversation History。

Codex 的 Compaction 则把这一点做到了模型/API 接口层。

早期 `/compact` 会把现有 Conversation 交给模型，请它生成一份 Summary，再用这份 Summary 作为新的输入。现在 Responses API 有专门的 `/responses/compact`，返回一个更小的 Item List，其中包含特殊的 `compaction` item，用来保存继续任务所需的状态。Codex 在超过 `auto_compact_limit` 后自动使用这一机制。

这些方案看起来差别很大。

Manus 在重读 Todo，Claude Code 在维护项目指令，Codex 在压缩整个 Conversation。

它们都在处理同一个现实：**Context 中的信息有层次。**

有些内容长期存在即可，有些内容需要在当前阶段重新浮到模型面前。

到这里，自然会出现一个新的问题。

既然不应该让所有东西永久占据 Model Context，那些退出 Context 的东西应该去哪？

---

## Context 的第三个缺陷，是它没有“身后”

LLM 的 Context Window 很像工作台。

东西放在桌面上，模型这一轮可以使用；移出桌面以后，模型本身并没有一个可靠的地方替你继续保存它。

这也是 Manus 把 **File System as Context** 单独列出来的原因。

把文件系统理解成“Context Window 不够大后的溢出区”会低估它的价值。长期 Agent 更麻烦的问题，是压缩通常不可逆。

假设第 10 步抓取了一篇很长的网页。当时 Agent 判断只有其中两段有用，于是把原文压成一个 Summary。

第 40 步，新的证据出现，Agent 才意识到原文中另一个此前没有进入 Summary 的字段才是关键。

如果第 10 步发生的只是：

$$
Raw\ Evidence
\rightarrow
Summary
$$

这条信息链已经断了。

文件系统允许另一种结构：

$$
Raw\ Evidence
\rightarrow
External\ State
$$

Model Context 里只留下摘要和引用。

网页可以退出当前 Prompt，原始内容还在文件里；搜索结果可以不继续占据几十轮上下文，路径仍然存在。后面的推理需要它时，再重新取回来。

OpenClaw 在这件事上的抽象很清楚。

它明确区分 Session Transcript 和当前 Model-visible Context。Pruning 可以把旧 Tool Results 从 in-memory Prompt 里移走，释放 Context Window，却不会重写磁盘上的 Session Transcript；Compaction 会把 Summary 写入 Transcript，同时保留较新的消息。OpenClaw 甚至把 Context Engine 提成一等接口，`assemble()`、`compact()` 以及 Subagent 的 Context Lifecycle 都可以由 Context Engine 控制。

DeepSeek Harness 走得更彻底。

它把 Session 建模成 durable event stream。Tool Call、Tool Result、Compaction 等首先都是 Session Event，模型看到的 History 是从这份持久状态派生出来的 Surface。Event 本身和“这一轮要不要让模型看到它”不再是一回事。

Pi 也保留了类似的分离。Session 使用 JSONL 持久化，并通过 `id/parentId` 形成树。默认 Compaction 是 Lossy 的，官方文档因此专门提醒：真正关键的上下文可以先让 Agent 写到文件，再开启新的 Session；完整 Session History 仍然可以通过 Tree 回去查看。

走到这里，Context 和 History 已经很难继续混为一谈。

**History 是 Agent 已经经历过的世界；Context 是这一轮允许模型看到的那一部分。**

一旦两者分开，Harness 也就获得了一项模型本身没有的能力：让信息暂时离开注意力，却不真正消失。

不过，完整历史里有一类东西经常最先被清理。

错误。

---

## Context 的第四个缺陷，是模型不会自己维护可靠的“已知与已排除”

Agent 执行一个命令，失败了。

对于一个追求简洁 Context 的系统，这段 Tool Call 和几百行 Error Log 很像垃圾。删掉以后 Prompt 更短，也更干净。

但世界已经发生了变化。

Agent 至少知道了一件新事情：这个操作在当前条件下行不通。

如果把失败完整擦掉，下一轮 ModelCall 得到的世界模型又回到了尝试之前。模型很可能再次提出同一个 Action，然后再次失败。

Manus 的 **Keep the Wrong Stuff In** 处理的是这个问题。

错误不是历史里的噪声。它是负证据。

当然，保留错误并不意味着几千行 Stack Trace 要永远待在 Context。长期运行以后，更有价值的表示可能是：

```text
Attempt:
npm install foo@2

Result:
Dependency resolution failed.

Learned constraint:
foo@2 conflicts with the current React version.

Evidence:
logs/install-182.txt
```

原始 Error 仍然由文件系统保存，Context 中留下的是这次失败对 Agent 世界认识造成的变化。

DSH 的 Event Log 很适合这种模式。失败首先是一条持久事件，Compaction 可以改变模型表面上看到的 History，却没有必要改写 Source of Truth。Pi 的 Session Tree 同样保留走过的路径；Fork 和 Tree Navigation 允许用户回到之前的节点，而不需要假装后来失败的分支从未出现。

这让 Memory 的含义也稍微发生了变化。

Agent 需要保存的不只是什么是真的，也包括哪些可能性已经被排除了。

到这里为止，几个问题都和“丢失”有关：算力让我们不愿意反复读，长 Context 让重要信息逐渐沉下去，Compaction 会损失细节，Cleaner 又可能把失败一起擦掉。

Manus 的最后一条原则有些不同。

它处理的是一种更反常的情况：

**历史没有被忘掉，反而因为留得太完整，开始把模型困住。**

---

## Context 的第五个缺陷，是它会反过来塑造模型

Agent Loop 天然会制造自己的 Few-shot Dataset。

第 \(t\) 轮，模型产生：

$$
A_t
$$

到了下一轮，这两样东西又重新出现在 Context：

$$
C_{t+1}=C_t+A_t+O_t
$$

循环足够久以后，模型看到的已经不只是用户写下的 Instruction，还有几十个由自己生成的 Action–Observation Pair。

Manus 把这个问题叫作 **Don't Get Few-Shotted**。

如果前十轮都是：

```text
search
open
search
open
search
open
```

模型很容易继续沿着同一种节奏行动。Manus 会刻意避免让 Serialization 和表达变得过度机械，因为重复模式本身就会成为越来越强的 in-context demonstration。

在代码 Agent 里，它可能表现成某一类工具调用被不断重复。

到了 Research 或 Brainstorming，这个问题会更有意思。

第一轮产生：

* Vector Memory
* Graph Memory
* Summary Memory

再要求三个“完全不同”的方案，可能得到：

* Multimodal Vector Memory
* Hierarchical Graph Memory
* Adaptive Summary Memory

语言表面发生了变化，搜索仍然停留在三个旧区域附近。

模型没有在 Session 中重新训练，参数也没有改变。改变的是：

$$
P(A\mid C)
$$

历史越来越明确地告诉模型：“这个任务中的好答案，大概长这样。”

这里可以把问题叫作 **Contextual Semantic Contraction**。

它和训练阶段讨论的 Mode Collapse 有区别。很多 Alternative Mode 可能仍然存在于模型能力里，只是在当前 History 的条件下越来越难被访问。

这也解释了为什么一些看似单纯用于“管理 Context 长度”的 Harness 机制，对开放式搜索同样重要。

Pi 的 Session 原生就是 Tree，可以从较早节点 Fork 出新的 Session，或者在树中切换 Branch。新的分支继承分叉之前的状态，却不必继续背负后来产生的整条历史。

OpenClaw 的 Context Engine 对 Subagent 也区分 `isolated` 和 `fork` 两种 Context Mode。一个 Child 可以获得父级的一部分上下文，也可以以更轻量、更干净的状态开始。

Anthropic 的 Multi-agent Research 则把这种隔离放到了更大的尺度。Lead Researcher 将不同方向交给独立 Subagent，每个 Subagent 使用自己的 Context Window 探索，再把压缩后的结果返回给 Lead。Anthropic 原本强调的是并行搜索和 Context Compression，但这种设计还有一个很直接的结果：不同探索路径不会从一开始就共享全部中间轨迹。

真正的并行探索，需要一定程度的 Context Independence。

如果三个 Subagent 都提前看到另外两个 Agent 已经提出的全部 Hypothesis，它们虽然并行运行，搜索分布却很可能迅速靠拢。

这里还有一步目前主流 Harness 很少显式去做。

假设前三轮已经产生：

```text
Vector-store memory
Graph memory
Summary memory
```

传统 History 会把这些答案原样带入下一轮。

对于探索任务，它们也可以换一种表示：

```text
Explored regions:

- embedding-based retrieval
- explicit relational representation
- lossy summarization

Search outside these regions.
```

过去的方案不再作为三个 Positive Example 出现，而成为已经访问过的语义区域。

同一份 History，换一种进入 Context 的方式，就会改变下一步的搜索分布。

这时 Context Manager 管理的已经很难说只是 Token 了。

---

## Context 逐渐成为一种 Policy

把 Manus、Codex、Claude Code、DSH、Pi、Hermes 和 OpenClaw 放到一起，有些共同方向已经比较清楚。

长期状态逐渐被移出单一 Conversation History；完整证据和模型可见 Context 开始分离；Prompt Prefix 被刻意保护；Compaction 越来越像任务状态迁移，而不是简单的聊天摘要；Fork、Reset、Subagent Isolation 则开始给 Agent 提供不同的 Context 拓扑。

OpenClaw 把这个趋势直接写进了接口：Context Engine 可以决定如何 assemble、compact，以及如何准备 Subagent 的上下文。

从这个角度看，一次 ModelCall 可以写成：

$$
S_t
\xrightarrow{H}
C_t
\xrightarrow{\pi_\theta}
A_t
$$

\(S_t\) 是 Agent 真实拥有的状态。

\(C_t\) 是 Harness 从这些状态中为模型构造出的工作上下文。

模型最终做出的 Action，并不只取决于参数 \(\theta\)，也取决于 Harness 如何完成这次投影。

前面的几个问题也可以重新放到这张图里看。

KV Cache 决定了投影怎样组织更便宜。

Lost in the Middle 决定了什么信息需要重新进入显著位置。

Filesystem、Event Log 和 Session Tree 决定了什么可以暂时退出，却保持可恢复。

错误记录维护 Agent 对世界已经获得的负证据。

Context Reset、Fork 和 Isolation 则影响模型是否会被自己的过去牢牢锚定。

所以 Context Engineering 最后处理的，不只是“还有多少 Token”。

它在相当程度上决定了：

> **下一次 ModelCall 处在怎样的认知状态。**

---

## 脚手架会随着模型移动

现在再回到文章开头留下的那条线：

$$
\text{Model Deficiency}
\rightarrow
\text{Harness Compensation}
\rightarrow
\text{Internalization}
$$

这件事已经在真实产品里发生。

Codex 最初的 Compaction 需要用户手工运行 `/compact`，通过普通模型调用生成 Summary；今天 Responses API 已经提供专门的 compact endpoint，甚至返回保存模型 latent understanding 的 opaque compaction item。

Anthropic 的长期 Agent 实验给出了更直接的例子。他们此前依赖结构化 Handoff 和任务分块支持长时间工作；随着模型能力提升，Harness 中某些原来必需的脚手架可以重新评估甚至移除。Anthropic 对这件事的描述很值得记住：Harness 的每个组件都隐含了一个关于“模型自己做不到什么”的假设。模型变了，这些假设也需要重新验证。

这种演化不会让 Harness 最终消失。

Sandbox、Permission、Authentication、Persistence、Audit 属于真实系统的边界。它们存在的原因和模型聪不聪明没有直接关系。

更容易被模型继续吸收的，是 Harness 里那些认知性的脚手架：如何选择工具、如何保持计划、如何压缩 Context、如何判断哪些状态值得保留、如何在长任务里重新建立注意力。

看今天的 Agent Harness，会看到许多很具体甚至有些琐碎的工程细节：为什么 Tool Schema 不能随便重排，为什么 Todo 要反复读，为什么 Error 不应该立即清掉，为什么一份完整 Transcript 和这一轮 Prompt 应该是两回事，为什么有时重新开一个 Context 比继续追加历史更有效。

这些细节连在一起，恰好构成了一张模型缺陷地图。

**看一个时代的 Harness，也是在看这个时代的模型周围还需要哪些脚手架。**
