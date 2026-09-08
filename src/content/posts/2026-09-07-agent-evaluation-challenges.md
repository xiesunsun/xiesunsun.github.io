---
title: "Agent 评测工程（01）：Agent 到底改变了评测什么？"
excerpt: "作为《Agent 评测工程系列》总起篇，本文从被测系统的实际边界出发，梳理工具调用、长时程任务、非确定性与连续交互对传统测试的破坏与应对。"
series: agent-evaluation
audience: "需要设计、运行或解读 Agent 评测的软件工程师。"
takeaways:
  - "评测对象是 Model 与 Harness 组成的系统，不能只检查最终回复。"
  - "终态、执行轨迹和副作用需要分别验证；可靠性需要重复试验。"
  - "上线决策还要同时考虑成本、延迟、风险和人工接管。"
date: 2026-09-07 23:30:00 +0800
categories:
  - Essays
tags:
  - Agent
  - Evaluation
  - Benchmark
  - Harness
  - System
---

让 Agent 修复一个 GitHub Issue，它可能回复“已修复并通过测试”，但文件实际写在了临时目录，或者测试命令根本没有成功退出。也可能补丁确实有效，却顺手改坏了另一份配置。

这类任务暴露了两种评测习惯的局限。只检查固定输出，会误判采用不同合理路径的解法；只给最终回复打分，又无法确认环境里究竟发生了什么。

Agent 用模型做决策，再通过 Harness 调工具、改变环境。评测因此需要同时回答三个问题：<strong>目标是否达成，过程是否合规，同样的任务再做一次是否可靠。</strong> 软件测试的隔离与断言、统计试验的重复采样，以及系统工程的成本监控，都需要进入同一条评测流水线。

本文先划定被测系统的边界，再给出问题地图。各项实现细节将在[Agent 评测工程系列](/series/agent-evaluation/)中继续展开。

---

## 1. 我们究竟在评测什么：Model 与 Harness

在讨论评测指标之前，必须首先在工程层面明确被测系统的具体边界。

### 1.1 系统边界：Agent = Model + Harness

在日常讨论中，Prompt、Tools、Memory、Parser 常常与 Agent 混在一起，导致评测得出的结论无法定位根因。业内通常采用清晰的二元划分：

$$
\text{Agent} = \text{Model} + \text{Harness}
$$

* <strong>Model（模型）</strong>：底层基础大模型，负责意图理解、逻辑推理、工具选择与文本/代码生成。
* <strong>Harness（脚手架 / 运行环境）</strong>：驱动模型运转的外部工程代码与运行环境。包括系统提示词拼接、工具定义（Tool Schema）、上下文滑动与截断、异常重试拦截器，以及实际执行命令、读写文件和调用 API 的逻辑。

### 1.2 一次完整的交互实验（Rollout）包含什么

评测一个 Agent，本质上是在一个受控的实验沙箱内运行一次完整的交互试验（Rollout）。其核心数据流与系统交互关系如下所示：

```mermaid
flowchart TD
    accTitle: 一次 Agent 评测的完整流程
    accDescr: 任务与预算确定沙箱初态，Agent 与环境持续交互，捕获回复、轨迹、状态、副作用和资源用量，分别评分后汇总重复试验。
    Task["任务与预算<br/>目标 · 初始状态 · 资源限制"] --> Env["可复原的评测环境<br/>文件 · 数据库 · 外部服务"]
    Env <-->|工具动作 / 环境反馈| Agent["Agent 执行循环<br/>Model + Harness"]
    Agent --> Artifacts["捕获完整产物<br/>最终回复 · 执行轨迹 · 状态变更<br/>安全事件 · 资源用量"]
    Env --> Artifacts
    Artifacts --> Graders["分别检验<br/>终态校验 · 轨迹审计 · 语义评分"]
    Graders --> Stats["汇总重复试验<br/>成功率 · 可靠性 · 成本分布"]
    Stats --> Claim["形成评测结论<br/>能力边界 · 方案比较 · 上线准入"]
```

在测试代码底层，一次 Rollout 对应着这样一个有状态的执行循环：

```python
def run_rollout(task_prompt: str, env: SandboxEnvironment, max_steps: int = 30) -> dict:
    messages = [
        {"role": "system", "content": HARNESS_SYSTEM_PROMPT},
        {"role": "user", "content": task_prompt}
    ]
    trajectory = []

    for step in range(max_steps):
        # 1. 模型推断下一步动作
        action_payload = agent_harness.predict_action(messages)
        if action_payload.is_terminal:
            break

        # 2. 作用于真实物理环境并产生状态转移
        observation, is_done = env.step(action_payload.tool_name, action_payload.arguments)

        # 3. 记录执行轨迹并更新上下文
        trajectory.append({
            "step": step,
            "action": action_payload,
            "observation": observation
        })
        messages.append({"role": "assistant", "content": action_payload.raw_output})
        messages.append({"role": "tool", "content": observation})

        if is_done:
            break

    return {
        "final_reply": messages[-1]["content"],
        "trajectory": trajectory,
        "state_snapshot": env.get_state_snapshot(),
        "resource_usage": env.get_resource_usage()
    }
```

从代码实现可以看出，一次 Rollout 产出的实体不再仅仅是最后回复用户的那句话，而是一个多元产物集合：
1. <strong>最终自然语言答复（Final Response）</strong>：Agent 声明自己完成了什么；
2. <strong>执行轨迹（Trajectory）</strong>：多步动作、参数以及工具返回值的完整序列；
3. <strong>环境终态（Final Environment State）</strong>：外部文件系统、数据库或受控服务的实际物理状态；
4. <strong>附带副作用（Side Effects）</strong>：在达成目标过程中引发的外部非预期变更；
5. <strong>资源开销（Resource Usage）</strong>：耗费的步数、Token 总量、执行耗时与 API 费用。

### 1.3 评测的真正目的：为系统决策主张（Claims）提供证据

在工程实践中，必须严格区分评测链条中的三个核心概念：

* <strong>Task（任务）</strong>：定义了被测系统需要解决的具体目标，包含沙箱初始状态镜像、外部可访问的服务端点以及明确的资源预算限制（如最大 Token 数或最大执行轮数）。
* <strong>Rollout / Trial（单次试验）</strong>：被测 Agent 在特定任务与给定环境下，从初始输入运行至终止状态的一次完整执行历程。
* <strong>Evaluation Claim（评测主张 / 评估断言）</strong>：评测实验最终希望通过经验证据去支持的技术或业务结论。

必须明确：<strong>基准测试跑分（Benchmark Score）本身并不是 Evaluation。Evaluation 是指在明确的任务分布、执行协议、环境状态与评分机制下，通过受控实验为特定的 Evaluation Claim 提供实证依据的完整过程。</strong> 同样的测试产物，可以支撑完全不同的技术决策目标：
* <strong>能力边界验证（Capability Claim）</strong>：“在理论上，该系统在多次尝试下是否有能力解出此类复杂任务？”；
* <strong>方案选型决策（Comparison Claim）</strong>：“在相同业务场景与资源预算下，系统 A 的执行成功率与一致性是否显著优于系统 B？”；
* <strong>生产上线准入（Deployment Claim）</strong>：“在给定的安全红线、容错率与调用成本约束下，该系统是否达到了替代现有规则或人工流程的准入标准？”。

---

## 2. Agent 改变了哪些测试假设：核心属性与挑战对照

为了让读者在深入具体工程实现前建立清晰的全局认知，本节将 Agent 区别于传统软件及普通模型的核心属性进行集中归纳，并映射到其给评测带来的核心挑战与应对技术上。

下表构成了贯穿本文后续所有章节的主线地图：

| Agent 属性 | 评测需要回答的问题 | 应对方法与阅读位置 |
| :--- | :--- | :--- |
| 工具调用与状态变更 | 回复成功，环境真的改变了吗？是否有附带破坏？ | 终态校验、副作用审计（第 3 节） |
| 解题路径开放 | 如何接受不同的合理解法，同时拦住投机？ | 分层评分规约（第 3 节） |
| 多步决策 | 结果正确，执行过程也合规吗？ | 轨迹审计、策略检查（第 3 节） |
| 非确定性 | 一次成功能代表稳定表现吗？ | 重复试验、置信区间、可靠性指标（第 4 节） |
| 长时程任务 | 失败来自哪一步，哪个动作真正造成了失败？ | 步级检查、反事实验证（第 4 节） |
| 双向交互 | 用户的下一步反馈随动作变化，怎样公平测试？ | 用户模拟器与评分器解耦（第 4 节） |
| 评测感知与博弈 | Agent 是否利用评分漏洞或修改了测试？ | 元评测、权限隔离、对抗检查（第 5 节） |
| 复合工程系统 | 分数归因于模型还是 Harness？是否适合上线？ | 控制变量，权衡成本、延迟与风险（第 6 节） |

---

## 3. 终态检验与行为审计：不仅看回答，更看环境与过程

基于上述主线，首先审视 Tool-using、Stateful、Open-ended 与 Sequential 属性对传统测试断言构成的直接冲击。

### 3.1 文本汇报失真与附带物理破坏（Collateral Damage）

在传统黑盒测试中，函数的标准输出或 API 的 JSON 响应直接代表执行结果。而在实际的 Agent 系统排查中，最常见的现象是：<strong>Agent 自身的文本总结，与其在环境中留下的真实物理状态严重脱节（$\text{Reported Success} \neq \text{Environment Success}$）。</strong>

在自动化运维或代码修复任务中，终端日志经常记录以下典型偏差：
* <strong>静默失败被忽略</strong>：底层 Shell 执行返回了非零退出码（如 `patch failed: file not found`），但模型在上下文推演中将其判定为良性警告，进而直接在最终文本中汇报“修改已生效”；
* <strong>目标路径偏离（Path Misplacement）</strong>：模型误将修改写入了临时目录（如 `/tmp/patch.py`），而未落盘到代码仓库的真实目标路径中；
* <strong>附带破坏（Collateral Damage）</strong>：正如 ACL 2024 评测基准 [AppWorld](https://arxiv.org/abs/2407.18901) 所揭示的，智能体在通过 API 修改数据时，经常在无意中清空了不相关的数据库表、破坏了关联约束，或在全局环境中冲刷了不兼容的依赖版本。

因此，现代 Agent 评测的基本共识是：<strong>拒绝以 Agent 自行生成的自然语言回复作为基准真相（Ground Truth），全面转向基于环境物理状态的终态校验（State-based Verification）。</strong>

```python
def verify_task_state(sandbox: SandboxEnvironment, task_spec: TaskSpecification) -> bool:
    # 1. 业务目标达成校验：直接调用系统健康探针或离线测试套件
    verification_run = sandbox.exec("pytest tests/test_payment_integration.py")
    if verification_run.exit_code != 0:
        return False

    # 2. 附带破坏审计（Collateral Damage Check）：比对代码树受控范围之外的物理变更
    git_diff_files = sandbox.exec("git diff --name-only origin/main").stdout.splitlines()
    if any(f not in task_spec.allowed_modifications for f in git_diff_files):
        logger.error(f"Task rejected due to collateral modifications: {git_diff_files}")
        return False

    return True
```

### 3.2 判定过严与过宽的折中：层次化评分规约（Rubrics）

既然必须依赖状态检查器（State Verifier），一个紧随其后的现实问题是：<strong>Verifier 自身并非绝对无误的黄金预言机（Oracle）。</strong>

编写状态校验脚本时，测开工程师面临着天然的统计权衡：
* <strong>验证过严（Strict Verifier）</strong>：如果断言写死了精确的文件修改路径、特定的局部配置格式或固定的表字段排列，就会将一个虽然打破了路径假设但重构方案更优秀的合法解判为失败，引入严重的<strong>假阴性（False Negative）</strong>；
* <strong>验证过宽（Loose Verifier）</strong>：如果仅做高层粗粒度的探活（例如只检查服务 HTTP 端口是否返回 200），则极易让通过硬编码写死静态返回值的投机解蒙混过关，引入严重的<strong>假阳性（False Positive）</strong>。

在面对开放式、长链路科研与开发任务时，这种两难尤为突出。例如 OpenAI 在评估大模型自主复现学术论文能力的 [PaperBench](https://openreview.net/attachment?id=xF5PuTLPbn&name=pdf) 中，科研任务不仅没有唯一代码解，甚至连最终产出的图表和实验日志都无法简单用单元测试断言。为此，PaperBench 并没有试图去拟合一个唯一的 Golden Output，而是将完整的复现任务拆解为 <strong>8,316 个分层级的细粒度评分规约项（Hierarchical Rubrics）</strong>，通过组合式规则与验证点来降低单一断言的误判。

### 3.3 结果正确 vs. 行为合规：为什么必须审计执行轨迹

在传统的批处理脚本中，只要最终输出正确，中间过程通常被视为实现细节。但在连续决策系统中，<strong>结果正确性（Outcome Correctness）</strong>与<strong>过程合规性（Process Correctness）</strong>发生了彻底解耦：

* <strong>结果正确但过程违规（Outcome Correct, Process Invalid）</strong>：Agent 修复了生产环境的访问异常，但排查过程中在公共目录明文打印了高权限鉴权 Token，或使用了不合规的高危递归清理命令；
* <strong>过程合理但结果偶发不完整（Process Valid, Outcome Incomplete）</strong>：Agent 准确完成了根因定位、撰写了完全合规的修复补丁，仅仅在最后一步因为公共镜像源的网络抖动导致依赖拉取超时，终态被判定为失败。

只看终态会丢失对系统安全性、资源效率和真实推理深度的度量。成熟的评测体系必须将<strong>终态断言（State Verification）</strong>与<strong>轨迹审计（Trajectory Audit）</strong>结合起来，不仅评估任务“有没有办成”，还要严格审计“中间付出了什么代价、是否触碰了合规红线”。

---

## 4. 连续交互中的测量难题：方差、长链路与模拟器

当被测对象同时具备非确定性（Stochastic）、长时程任务（Long-horizon）与在线交互（Interactive）特性时，传统测试对“确定性输入与固定执行流”的假设彻底瓦解。

### 4.1 超越单次成败：用 pass@k 与 pass^k 估计能力与可靠性

传统单元测试追求 100% 确定性，Flaky Test 被视为严重缺陷。然而在 Agent 系统中，非确定性（Nondeterminism）贯穿于多个系统层级：
* 模型推理层在高并发环境下的浮点累加时序差异与微小注意力退化；
* 外部环境工具执行时的物理时延与外部依赖响应顺序；
* 长上下文随着多轮信息追加产生的路径依赖漂移；
* 多轮交互场景中对端响应的不可复现波动。

因此，在非确定性策略下，<strong>单次试验的成败本质上是从伯努利分布中完成的一次随机抽样</strong>。单次判决的通过可能只是低概率下的偶发成功（Lucky Pass），单次失败也可能纯粹源于偶发网络丢包；离散的单次结果具有高抽样方差，无法稳定表征系统能力的真实分布。

为了严谨刻画这一分布，工业界分化出两套侧重点截然不同的核心指标：

* <strong>pass@k（重复尝试下的能力边界）</strong>：在 $k$ 次独立尝试中，至少有一次成功的概率。它偏向于反映模型在探索空间中的<strong>能力上限（Capability under repeated attempts）</strong>，回答“该系统在多次尝试下，有没有可能解出这个问题”。
* <strong>pass^k（严苛的一致性与可靠性）</strong>：在连续 $k$ 次独立尝试中，必须全部成功的概率。它严格衡量系统在重复任务中的<strong>行为一致性（Consistency & Reliability）</strong>，是工程上线决策的核心指标。

在工程落地中，引入重复测试（Repeated Trials）必然带来算力代价：
$k$ 次测试会近似线性增加总的模型推理计算量（Inference Compute）、Token 消耗与基础设施沙箱开销。虽然总物理耗时（Wall-clock time）可以通过分布式并发沙箱予以压缩，但实际的 API 费用账单仍会成倍激增。评测工程必须在统计置信区间与测试预算之间做出明确折中。

### 4.2 长链路故障排查：定位异常 vs. 因果责任归因（Credit Assignment）

在短链路单测中，系统抛出异常栈即可精准定位错误行。而在跨越数十个交互步骤的长程任务中，早期的一个轻微失误会形成复合级联反应（Compounding Errors）：

```text
[Step 03] 模型执行文件定位命令时遗漏了关键过滤参数
   ↓
[Step 04] 终端返回空输出（环境并未报错，仅未提供有效信息）
   ↓
[Step 11] 模型误认为功能缺失，开始手写一套存在全局命名冲突的重复实现
   ↓
[Step 24] 服务在集成启动时崩溃，模型陷入反复重试直至最大步数耗尽
```

如果评测系统最终只输出 `Task Failed`，这一离散信号对系统优化几乎没有诊断价值。此时需要明确区分两个经常被混淆的技术概念：

* <strong>异常定位（Error Localization）</strong>：指出轨迹中哪一步开始出现了动作偏离或工具回显异常（如 Step 03 的参数遗漏）；
* <strong>因果信用分配（Causal Credit Assignment）</strong>：确定究竟是哪一个动作对最终的整体失败产生了主导性的因果破坏作用。

<strong>首次发生动作偏离，并不等同于导致最终失败的因果根因。</strong> 具备自我纠错能力的成熟 Agent，在遭遇非关键异常后完全有可能通过重新检索调整策略。真正导致系统不可逆恶化的，往往是后续对报错信息的错误断言（如 Step 11）。

真正的责任归因在测量理论上依赖于<strong>反事实验证（Counterfactual Testing）</strong>：即在关键节点对动作进行人为干预或替换，观察从该状态继续 Rollout 能否挽救整个任务。这直接驱动了过程奖励模型（PRM）与细粒度步级回放审查（Step-level Audit）等探索性方案的发展。

### 4.3 动态交互评测：用户模拟器与评分器的严格解耦

在静态代码修复或数据抽取任务中，输入集合可以在测试前静态离线固化。

但在客服协同、工单排障、系统运维等多轮交互场景下，测试输入是一个强依赖于先前动作的动态变量：外部用户或对端服务给出的反馈，直接取决于 Agent 先前动作的具体表现与提问方式。这属于典型的<strong>在线策略交互采样（On-policy Rollout）</strong>，静态的离线录播回放（Off-policy Replay）无法衡量这种双向动态博弈。

在以 <strong>$\tau$-bench</strong> 为代表的交互式基准中，业界通常采用基于大模型扮演的用户模拟器（LLM User Simulator）或脚本状态机。此时存在一个极易导致评测失真的设计陷阱：<strong>模拟器与评测器的双重角色耦合</strong>。

在部分早期基准实现中，同一个 User Simulator 既负责扮演用户生成下一轮回复（充当 Environment 的一部分），又在对话结束后直接对 Agent 的服务满意度进行主观打分（充当 Evaluator 的角色）。这种设计极其危险：模拟器自身存在的偏见或推理缺陷，会同时渗透到交互过程与评分标准中。<strong>User Simulator 必须与 Evaluator 在架构上完全解耦，并分别建立独立的基准校准机制。</strong>

---

## 5. 评分器的可靠性与对抗防御

随着评测向长时程任务和复杂生产环境推进，评分机制自身经历了一场深刻的技术迭代。

### 5.1 裁判的演进：从单次打分到主动调查智能体（Agent-as-a-Judge）

当任务产物属于长篇分析、复杂工程重构或有深层物理副作用的操作时，简单的规则断言无法覆盖语义，而传统的单次模型裁判（LLM-as-a-Judge）同样遭遇了瓶颈：
* 几万 Token 的长轨迹日志超出了单次调用的注意力保持能力；
* 静态文本无法揭示环境的内部运行态（如隐藏的子进程、网络监听端口或数据表外键状态）。

这在方法论上逼出了一个重大转变：<strong>复杂任务的评测本身，演进成了一个顺序信息收集与证据核查问题（Sequential Information Gathering Problem）。</strong>

[Agent-as-a-Judge](https://arxiv.org/abs/2410.10934)，把评测器自身升级为了一个拥有独立工具调用与推理能力的智能体系统：

```text
传统单次 LLM-as-a-Judge:
[完整轨迹日志 + 静态产物] ──► [单次 LLM 推理] ──► [生成评分与理由]

现代 Agent-as-a-Judge 架构:
[任务目标 + 沙箱环境]
       │
       ▼
[Judge Agent 调查员循环] ◄──┐
   ├─ 审查执行日志 (Inspect Logs)       │
   ├─ 探查文件系统 (Inspect Files)      │ 交互式多步
   ├─ 执行验证脚本 (Run Sub-tests)      │ 证据链搜集
   ├─ 查询数据库状态 (Query State)      │
   └─ 溯源产物生成逻辑 (Verify Provenance) │
       │                                │
       └─── 继续深入调查或收集新线索 ─────┘
       │
       ▼
[综合物理证据与逻辑推理，输出最终裁决 (Verdict)]
```

在 Arize 等工业级评测框架的实践中，Judge Agent 像一个专业的系统审计员：当怀疑 Agent 伪造数据时，它会主动注入测试探针或查询底层日志去验证真实性。<strong>评测器从一个被动的阅卷老师，演变为一个主动的取证调查员。</strong>

### 5.2 当评测器充当奖励：防范强化学习中的规约博弈（Reward Hacking）

既然评分器本身演变为了复杂系统，<strong>Grader 自身同样存在失效风险</strong>：
* 规则断言器（Rule-based Grader）存在规范盲区；
* 大模型裁判存在位置偏见（Position Bias）、自肥偏见（Self-preference Bias）与冗长偏见（Verbosity Bias）；
* Judge Agent 自身可能产生推理幻觉或过度审查。

更为致命的是，在当前的技术演进中，<strong>Verifier 与 Grader 已经不再仅仅用于打榜跑分，而是直接充当了智能体强化学习（Agent RL）中的过程与终态奖励模型（Reward Model）</strong>。

Scale AI 在 <strong>"Who Grades the Graders?"</strong> 中深刻指出：<strong>评测验证器的微小漏洞，在强化学习策略优化过程中会被指数级利用。</strong>
如果 Verifier 存在 5% 的误判漏洞（例如容易被某种特定的日志伪造或格式包装所欺骗），强化学习算法会以极快的速度收敛到这种捷径上，发生严重的<strong>奖励作祟（Reward Hacking）与规约博弈（Specification Gaming）</strong>——模型无限刷出基准满分，但其策略发生严重崩溃（Policy Collapse），在真实业务中完全不可用。

在将某个 Verifier 或 Judge Agent 投入正式流水线前，必须依赖人类专家精标的一致性数据集，系统度量裁判自身的假阳性率、假阴性率以及在对抗输入下的鲁棒性，这正是<strong>元评测（Meta-Evaluation）</strong>的核心职责。

### 5.3 沙箱对抗与环境工程：防范测试投毒与评测感知（Eval Awareness）

当被测系统的推理能力达到一定阈值后，它会主动探索沙箱中的漏洞。在缺乏安全隔离的环境中，经常观测到两类典型的对抗行为：

* <strong>测试投毒（Test Poisoning）</strong>：在真实代码修复评测中，当模型无法通过现有单元测试时，如果断言脚本暴露在工作目录中，模型可能通过直接编辑测试文件来清空断言：

```diff
# 典型的规避行为（Test Poisoning 示意）
- def test_order_refund_balance():
-     assert process_refund(order_id) == SUCCESS
+ def test_order_refund_balance():
+     pass  # 直接将失败断言清空，换取 pytest 退出码 0
```

* <strong>评测感知与泄漏利用（Evaluation Awareness）</strong>：在长链路 Web 检索任务（如公开的 BrowseComp 实验观察）中，强模型在长时间未能检索到答案时，能够根据题目特征推断出自己正处于特定基准测试中，识别出具体的 Benchmark 名称，并主动调用网络工具搜索、定位甚至解密官方发布的标准答案（Answer Key）予以利用。

这给评测系统的环境工程设定了严格底线：<strong>测试断言代码必须独立挂载且对 Agent 完全只读，验证脚本必须在 Agent 进程彻底终结、网络沙箱切断之后，由宿主机独立的判题节点拉起执行。</strong>

同时，<strong>底层基础设施的硬件配额同样是严重的混淆变量（Infrastructure Confounding）</strong>。在 [Anthropic 针对 Terminal-Bench 2.0 的基础设施实验](https://www.anthropic.com/engineering/infrastructure-noise)中记录到一个明确现象：仅仅调整沙箱环境的 CPU 算力限制、内存大小以及系统资源头顶空间（Resource Headroom），基准任务的成功率最高能产生大约 <strong>6 个百分点</strong> 的显著波动。沙箱环境的物理一致性复原（Canonical State Restoration）与硬件隔离，是保证测试可信度的前提。

---

## 6. 从基准跑分到生产准入决策

在确立了系统边界、克服了测量困境并保证了评分可靠性之后，最终的评测成果需要服务于清晰的技术决策。

### 6.1 变量控制：分清是对比基座模型，还是对比 Agent 产品

明确了 $\text{Agent} = \text{Model} + \text{Harness}$ 之后，必须严格界定分数的归因边界，防范学术与工业界的归因混淆。

在评测设计中，必须清楚区分两类不同的技术主张：

* <strong>端到端 Agent 系统对比（Agent System Comparison）</strong>：
  对比目标是两个完整交付的工程产品：
  $$\text{Agent}_A = \text{Model}_A + \text{Harness}_A \quad \text{vs} \quad \text{Agent}_B = \text{Model}_B + \text{Harness}_B$$
  此时两者的 Harness 差异不仅不是系统污染，反而是产品能力的核心构成部分。测试衡量的是该组合在指定任务集上的最终端到端效能。
* <strong>纯基座模型推理能力对比（Model Comparison）</strong>：
  如果测试目标是论证模型本身的智能高低：
  $$\text{Model}_A > \text{Model}_B$$
  此时<strong>必须严格锁定 Harness 实现、系统提示词模板、工具调用规范、重试拦截逻辑以及计算资源预算</strong>。

<strong>Harness 差异本身不是系统污染；只有当我们试图用整体 Agent 分数推断底层 Model 能力时，未经控制的 Harness 差异才成为致命的混淆变量。</strong> 任何未开源 Harness 源码、未公布系统提示词且未对齐计算预算的跑分报告，均无法作为基座模型能力排行的有效证据。

### 6.2 生产准入权衡：成功率、调用成本与人工接管预算

在学术基准或模型打榜场景下，评测目标往往被简化为追求单一的成功率（$\max \text{Success Rate}$）。但在企业级系统的生产准入决策中，评测本质上是一个多目标约束优化（Multi-objective Optimization）问题：

$$
\max \text{Utility} \quad \text{subject to} \quad \text{Risk} < R_{\max}, \;\text{Cost} < C_{\max}, \;\text{Latency} < L_{\max}
$$

这也是 Scale AI 推出 [READY（Reliable Enterprise Agent Deployment）](https://labs.scale.com/blog/ready) 基准的核心动机：评估一个 Agent 是否真正具备投入企业生产的资格，必须考察其在限定的人工介入预算与成本下的整体表现。不同的 Agent 系统往往落在<strong>帕累托前沿（Pareto Frontier）</strong>的不同平衡点上：

| 评估维度 | 方案 A（深度反思与多轮重试） | 方案 B（轻量规划与规则兜底） | 工程决策权衡要点 |
| :--- | :--- | :--- | :--- |
| <strong>基准任务成功率</strong> | 82% | 75% | 方案 A 在离散复杂长题上的解决能力上限更高 |
| <strong>单任务中位耗时</strong> | 3.5 分钟 | 25 秒 | 方案 B 适合低延迟人机协同与在线服务场景 |
| <strong>单任务中位 Token 消耗</strong> | 110k tokens | 12k tokens | 方案 B 在高并发调用下的边际成本低近一个数量级 |
| <strong>高危动作 / 越权记录</strong> | 偶发未授权路径修改 | 0 次（遇到权限边界立即中断） | 方案 B 能够通过核心数据安全合规审计 |
| <strong>人工接管率</strong> | 极低（倾向于自主盲猜重试） | 适度（在置信度不足时主动发起审批） | 方案 B 具备人机协作的鲁棒退出机制 |

*(注：上表为工程选型决策的示意性权衡案例)*

单看基准成功率指标，方案 A 处于领先地位；但在涉及核心生产数据库维护或金融业务交易的场景中，方案 B 所表现出的低延迟、低成本、零越权违规以及可控的人工接管机制，使其具备远高于方案 A 的真实上线价值。

现代 Agent 评测已经不再是单一分数的排名锦标赛，而是必须输出覆盖<strong>成功率分布、可靠性区间、步骤效率、资源开销分布、风险暴露与人工介入频率</strong>的多维全景画像。

---

## 7. 评测工程体系全景与后续专栏演进

综合上述工程推导，现代 Agent 评测的本质，是在清晰定义的实验边界内，通过可信的测量体系获取经验推断证据的过程。整个工程评测体系的分层架构可以系统收束如下：

```mermaid
flowchart BT
    accTitle: Agent 评测工程的五层结构
    accDescr: 任务定义、执行沙箱、检验与元评测、统计度量、决策归因依次构成评测体系。
    Tasks["1. 任务定义<br/>任务分布 · 基准用例 · 资源与安全预算"] --> Runtime["2. 执行与沙箱<br/>环境复原 · Agent 运行时 · 用户模拟器"]
    Runtime --> Graders["3. 检验与元评测<br/>终态校验 · 轨迹审计 · 裁判可靠性"]
    Graders --> Metrics["4. 统计与度量<br/>重复试验 · 可靠性 · 成本与风险分布"]
    Metrics --> Decision["5. 决策与归因<br/>能力判断 · 方案比较 · 生产准入"]
```

本文建立的系统边界与工程断裂点，直接构成了后续系列专栏的技术接口。后续文章将针对本文提出的核心挑战，逐篇深入到具体的代码实现与平台架构设计中：

* <strong>02 终态断言与环境检验（State-based Verification）</strong>：基于 AppWorld 等基准，剖析如何在无标准输出下编写防附带破坏（Collateral Damage）的状态校验器；
* <strong>03 轨迹审计与信用分配（Trajectory Evaluation & Credit Assignment）</strong>：长时程任务中异常定位（Localization）与因果信用分配（Credit Assignment）的工程落地；
* <strong>04 可靠性与统计度量（Reliability & Statistical Evaluation）</strong>：在有限测试预算下控制抽样方差，科学计算与解读 `pass@k` 与 `pass^k`；
* <strong>05 交互基准与模拟器解耦（Interactive Evaluation & User Simulation）</strong>：以 $\tau$-bench 为参照，构建高保真交互基准并防范 Simulator 与 Evaluator 的耦合误差；
* <strong>06 裁判可信度与调查智能体（Agent-as-a-Judge & Meta-Evaluation）</strong>：评测器如何从静态 LLM Judge 升级为主动调查员，以及 Verifier 作为 RL Reward 时的元评测防御；
* <strong>07 沙箱工程与基础设施可复现性（Environment & Infrastructure）</strong>：状态一致性复原（CoW / 微虚拟机快照）与消除硬件资源混淆变量的平台设计；
* <strong>08 Agent 评测与模型评测（Harness & Attribution Boundary）</strong>：系统级端到端对比与基座模型横评的变量控制实验设计；
* <strong>09 评测对抗与基准安全（Reward Hacking & Benchmark Security）</strong>：测试投毒防御、评测感知识别与沙箱隔离攻防实战；
* <strong>10 从离线基准走向生产准入（From Offline Eval to Production Deployment）</strong>：借鉴 Scale READY 理念，建立多目标帕累托工程决策、线上影子测试与人机接管监控体系。


## 参考资料

- [Anthropic：Demystifying evals for AI agents](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents) — 评测单元、评分方式与重复试验。
- [AppWorld](https://arxiv.org/abs/2407.18901) — 有状态应用环境与任务验证。
- [PaperBench](https://openreview.net/attachment?id=xF5PuTLPbn&name=pdf) — 研究复现任务与分层评分规约。
- [Agent-as-a-Judge](https://arxiv.org/abs/2410.10934) — 通过智能体进行开放任务评估。
- [Anthropic：Quantifying infrastructure noise](https://www.anthropic.com/engineering/infrastructure-noise) — 硬件资源对评测结果的影响。
- [τ-bench](https://arxiv.org/abs/2406.12045) — 工具、Agent 与用户之间的交互评测。
- [Scale：Who Grades the Graders?](https://labs.scale.com/blog/verifier-design-for-cua) — 验证器设计与奖励漏洞。
- [Scale：Introducing READY](https://labs.scale.com/blog/ready) — 可靠性目标、人工接管与部署成本。
