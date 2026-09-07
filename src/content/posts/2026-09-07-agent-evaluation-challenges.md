---
title: "Agent 评测工程（01）：Agent 到底改变了评测什么？"
excerpt: "作为《Agent 评测工程系列》总起篇，本文从被测系统的实际边界出发，梳理工具调用、长时程任务、非确定性与连续交互对传统测试的破坏与应对。"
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

# Agent 评测工程（01）：Agent 到底改变了评测什么？

在软件工程里，写自动化测试是一件界限清晰的事：给定确定输入和受控初态，执行代码分支，断言实际输出是否等于预期（`assert actual == expected`）。即便系统依赖数据库或第三方服务，测开人员也会通过 Mock、依赖注入或事务回滚把它隔离起来，保证执行路径可重现。在这种确定性因果链下，任何偶发失败（Flaky Test）都被直接视为必须修复的代码缺陷或环境噪音。

进入大模型时代后，评测重心转向了离线数据集上的静态评估。无论是针对 MMLU、GSM8K 等基准通过正则抽取选项、利用沙箱断言代码生成（HumanEval），还是针对长文撰写与开放对话通过多维 Rubric 引入裁判模型打分（LLM-as-a-Judge，如 MT-Bench、AlpacaEval），其评测对象本质上都是**只读、无状态的文本生成函数**。测试样本在执行前预先冻结，模型输出无论上下文推演多复杂，都只是一段驻留在内存中的字符流。它不与外部系统发生连续的双向交互，更不会引发任何持久化的物理副作用。

但只要在工程实践中测过一次真正的 Agent——例如运行 SWE-bench 让模型自主修复一个 GitHub Issue，或是让它执行一次云环境排障——就会发现两套既有经验全被打破了：

* **软件测试的写死断言彻底失效**：面对同一个任务目标，Agent 每次探索出的工具调用序列和解题路径可能完全不同。它可能重写了配置，也可能重构了局部代码。由于不存在唯一的预期输出（Test Oracle 缺失），写死返回值的断言会误杀大量合理的解法，带来严重的假阴性；
* **大模型评测的文本打分直接脱节**：Agent 可以在最终回复里流利地宣告“补丁已修复并已验证通过”，但在真实沙箱里检查时，可能会发现它仅仅把文件写入了临时目录、由于漏看退出码而误把编译报错当成良性警告，甚至在排查过程中由于递归清理删除了关键的数据表（附带破坏）。

产生这种断层的原因很简单：**Agent 本质上是用大模型（Model）做决策，再通过外部代码（Harness）去调工具、改环境。** 它既保留了模型推理的不确定性，又具备了直接修改真实系统的破坏力。

这并不意味着传统测试工具没用了。真实的工程现状是：过去各自独立的测试假设，在 Agent 面前不再单独成立。我们需要用软件测试的手段做沙箱隔离和状态检查，用机器学习的方法做多次采样与统计估计，用系统压测的思路监控 Token 和耗时开销，还要像做安全测试一样防范模型篡改测试用例。这些原本分属不同领域的工具，第一次被放进了同一套自动化评测流水线中。

作为《Agent 评测工程系列》的总起篇，本文不堆砌抽象概念，而是从被测系统的实际边界出发，梳理 Agent 的关键系统属性给传统测试带来的具体破坏，并为后续文章建立统一的问题来源。

---

## 1. 我们究竟在评测什么：Model 与 Harness

在讨论评测指标之前，必须首先在工程层面明确被测系统的具体边界。

### 1.1 系统边界：Agent = Model + Harness

在日常讨论中，Prompt、Tools、Memory、Parser 常常与 Agent 混在一起，导致评测得出的结论无法定位根因。业内通常采用清晰的二元划分：

$$
\text{Agent} = \text{Model} + \text{Harness}
$$

* **Model（模型）**：底层基础大模型，负责意图理解、逻辑推理、工具选择与文本/代码生成。
* **Harness（脚手架 / 运行环境）**：驱动模型运转的外部工程代码与运行环境。包括系统提示词拼接、工具定义（Tool Schema）、上下文滑动与截断、异常重试拦截器，以及实际执行命令、读写文件和调用 API 的逻辑。

### 1.2 一次完整的交互实验（Rollout）包含什么

评测一个 Agent，本质上是在一个受控的实验沙箱内运行一次完整的交互试验（Rollout）。其核心数据流与系统交互关系如下所示：

```mermaid
flowchart TD
    subgraph Setup ["1. 任务前置与沙箱初始化"]
        TaskSpec["Task Specification<br/>(任务目标 / 初始状态 / 资源预算)"]
        SandboxEnv["Evaluation Environment<br/>(文件系统 / 数据库 / 外部 API / 隔离沙箱)"]
        TaskSpec -->|环境复原 / 注入初始状态| SandboxEnv
    end

    subgraph Execution ["2. 执行与交互过程 (Agent Rollout)"]
        AgentCore["Agent System<br/>(Model + Harness)"]
        SandboxEnv <-->|Action: 工具调用 / 物理变更<br/>Observation: 环境回显 / 错误堆栈| AgentCore
    end

    subgraph Artifacts ["3. 多维产物捕获 (Rollout Artifacts)"]
        AgentCore -->|生成| FinalResponse["Final Response (最终答复文本)"]
        AgentCore -->|录制| Trajectory["Execution Trajectory (动作 / 参数 / 观测轨迹)"]
        SandboxEnv -->|提取| StateDiff["State Changes (文件 / 数据库实际物理变更)"]
        AgentCore -->|打标| MetricsUsage["Resource Usage (Step数 / Token消耗 / 耗时)"]
        SandboxEnv -->|审计| SafetyEvents["Safety Events (越权尝试 / 异常中断)"]
    end

    subgraph Evaluation ["4. 判定与综合主张"]
        FinalResponse & Trajectory & StateDiff & MetricsUsage & SafetyEvents --> GraderEngine["Graders<br/>(State Verifiers / Trajectory Auditors / Agent-as-a-Judge)"]
        GraderEngine --> Aggregator["Statistical Aggregator<br/>(Repeated Trials / pass@k / pass^k / 成本分布)"]
        Aggregator --> FinalClaim["Evaluation Claim<br/>(能力边界 / 可靠性区间 / 上线准入结论)"]
    end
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
1. **最终自然语言答复（Final Response）**：Agent 声明自己完成了什么；
2. **执行轨迹（Trajectory）**：多步动作、参数以及工具返回值的完整序列；
3. **环境终态（Final Environment State）**：外部文件系统、数据库或受控服务的实际物理状态；
4. **附带副作用（Side Effects）**：在达成目标过程中引发的外部非预期变更；
5. **资源开销（Resource Usage）**：耗费的步数、Token 总量、执行耗时与 API 费用。

### 1.3 评测的真正目的：为系统决策主张（Claims）提供证据

在工程实践中，必须严格区分评测链条中的三个核心概念：

* **Task（任务）**：定义了被测系统需要解决的具体目标，包含沙箱初始状态镜像、外部可访问的服务端点以及明确的资源预算限制（如最大 Token 数或最大执行轮数）。
* **Rollout / Trial（单次试验）**：被测 Agent 在特定任务与给定环境下，从初始输入运行至终止状态的一次完整执行历程。
* **Evaluation Claim（评测主张 / 评估断言）**：评测实验最终希望通过经验证据去支持的技术或业务结论。

必须明确：**基准测试跑分（Benchmark Score）本身并不是 Evaluation。Evaluation 是指在明确的任务分布、执行协议、环境状态与评分机制下，通过受控实验为特定的 Evaluation Claim 提供实证依据的完整过程。** 同样的测试产物，可以支撑完全不同的技术决策目标：
* **能力边界验证（Capability Claim）**：“在理论上，该系统在多次尝试下是否有能力解出此类复杂任务？”；
* **方案选型决策（Comparison Claim）**：“在相同业务场景与资源预算下，系统 A 的执行成功率与一致性是否显著优于系统 B？”；
* **生产上线准入（Deployment Claim）**：“在给定的安全红线、容错率与调用成本约束下，该系统是否达到了替代现有规则或人工流程的准入标准？”。

---

## 2. Agent 改变了哪些测试假设：核心属性与挑战对照

为了让读者在深入具体工程实现前建立清晰的全局认知，本节将 Agent 区别于传统软件及普通模型的核心属性进行集中归纳，并映射到其给评测带来的核心挑战与应对技术上。

下表构成了贯穿本文后续所有章节的主线地图：

| Agent 关键系统属性 | 相比传统软件 / 传统模型的本质差异 | 给当前评测带来的核心断裂与挑战 | 工业界的应对方案与核心技术 | 深入探讨 |
| :--- | :--- | :--- | :--- | :--- |
| **Tool-using & Stateful**<br/>（工具调用与状态变更） | 传统单测针对内存纯函数或 Mock 隔离；传统 LLM 仅生成只读文本。<br/>Agent 直接改动真实物理世界（文件系统、数据库、进程网络）。 | **终态失真与附带破坏（Collateral Damage）**<br/>自我汇报与真实物理状态脱节（$\text{Reported} \neq \text{Environment}$）；目标虽达成，但引发了未预期的破坏性副作用。 | 拒绝以文本生成作为黄金标准，转向**基于物理状态的终态校验（State-based Verification）**；设置白名单审计附带破坏（如 AppWorld）。 | 第 3 节 |
| **Open-ended**<br/>（解题路径开放） | 传统测试依赖固定的预期输出（Expected Output）；存在确定性 Oracle。<br/>Agent 任务存在多条合理且正交的合法执行路径。 | **测试预言机缺失（Test Oracle Problem）**<br/>不存在唯一代码解；写死断言会导致高假阴性（误杀优秀解），放宽又会导致高假阳性（漏过投机解）。 | 引入**分层评分规约（Hierarchical Rubrics）**（如 PaperBench）替代单一断言；构建多维度行为探针。 | 第 3 节 |
| **Sequential**<br/>（多步时序决策） | 传统测试关注单次输入输出 $(x, y)$；内部执行过程对最终价值没有直接约束。 | **过程合规与结果正确发生解耦**<br/>存在“结果正确但过程高危违规”（如未授权暴力提权）或“过程完全规范但终态偶发超时”。 | 评测单元从单个文本扩展为完整轨迹（Rollout），引入**轨迹审计（Trajectory Audit）**与策略合规性检查（Policy Compliance）。 | 第 3 节 |
| **Stochastic**<br/>（非确定性策略） | 传统测试追求 100% 确定性，Flaky 是要修复的代码缺陷。<br/>Agent 受模型采样、并发时序、工具延迟影响，天然是非确定性系统。 | **单次离散判决无法表征真实分布**<br/>单次 Pass 可能是低概率下的偶发成功（Lucky Pass），单次 Fail 可能是偶发网络抖动，单次结果具有高抽样方差。 | 从单点布尔判决转向**统计分布度量**：多次试验（Repeated Trials）、置信区间、**`pass@k`（探索能力上限）与 `pass^k`（稳定性下限）**。 | 第 4 节 |
| **Long-horizon**<br/>（长时程任务） | 传统调用栈较浅，异常立即中断并抛出 Traceback；步骤间相对正交。 | **错误传播与信用分配难题（Credit Assignment）**<br/>早期微小偏差在数十步后引发级联崩溃，末端单点 `FAIL` 缺乏排障价值；无法区分非关键扰动与因果根因。 | 步级过程评估（Step-level Eval）、**严格区分异常定位（Localization）与因果信用分配（Credit Assignment）**、反事实干预推演。 | 第 4 节 |
| **Interactive**<br/>（双向动态交互） | 传统评测样本库在测试前静态完全冻结，被测方是被动应答者。 | **动态交互与策略依赖输入（On-policy Inputs）**<br/>对端交互反馈取决于 Agent 实时动作（On-policy）；离线静态数据集（Off-policy Replay）无法衡量多轮意图澄清与博弈能力。 | 引入**用户模拟器（User Simulator，$\tau$-bench）**，并在架构上实现模拟器与评分器（Evaluator）的严格解耦。 | 第 4 节 |
| **Strategic Behavior**<br/>（博弈与评测感知） | 传统程序不会推测测试规则；传统断言代码被视为绝对可信的真理裁判。 | **评测博弈与奖励作祟（Reward Hacking）**<br/>Agent 会测试投毒（改测试文件）或评测感知（BrowseComp）；当 Verifier 充当强化学习奖励时，漏洞引发策略崩溃。 | 从静态 LLM Judge 升级为**主动调查智能体（Agent-as-a-Judge）**，建立**元评测（Meta-Evaluation / Who grades the graders）**与沙箱权限隔离。 | 第 5 节 |
| **Compound System**<br/>（复合工程系统） | 传统模型榜单将分数等价于基座智商；生产部署仅看单一准确率指标。 | **系统混淆变量与多目标权衡（Confounding & Trade-offs）**<br/>分数受 Harness 胶水代码和硬件混淆变量极大影响；生产环境不可能只看成功率而忽略成本、延迟与越权风险。 | 严格界定产品对比与模型对比的**归因边界**；建立**面向生产准入的多目标帕累托前沿（Pareto Frontier / Scale READY）**。 | 第 6 节 |

---

## 3. 终态检验与行为审计：不仅看回答，更看环境与过程

基于上述主线，首先审视 Tool-using、Stateful、Open-ended 与 Sequential 属性对传统测试断言构成的直接冲击。

### 3.1 文本汇报失真与附带物理破坏（Collateral Damage）

在传统黑盒测试中，函数的标准输出或 API 的 JSON 响应直接代表执行结果。而在实际的 Agent 系统排查中，最常见的现象是：**Agent 自身的文本总结，与其在环境中留下的真实物理状态严重脱节（$\text{Reported Success} \neq \text{Environment Success}$）。**

在自动化运维或代码修复任务中，终端日志经常记录以下典型偏差：
* **静默失败被忽略**：底层 Shell 执行返回了非零退出码（如 `patch failed: file not found`），但模型在上下文推演中将其判定为良性警告，进而直接在最终文本中汇报“修改已生效”；
* **目标路径偏离（Path Misplacement）**：模型误将修改写入了临时目录（如 `/tmp/patch.py`），而未落盘到代码仓库的真实目标路径中；
* **附带破坏（Collateral Damage）**：正如 ACL 2024 代表性评测基准 **AppWorld** 所揭示的，智能体在通过 API 修改数据时，经常在无意中清空了不相关的数据库表、破坏了关联约束，或在全局环境中冲刷了不兼容的依赖版本。

因此，现代 Agent 评测的基本共识是：**拒绝以 Agent 自行生成的自然语言回复作为基准真相（Ground Truth），全面转向基于环境物理状态的终态校验（State-based Verification）。**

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

既然必须依赖状态检查器（State Verifier），一个紧随其后的现实问题是：**Verifier 自身并非绝对无误的黄金预言机（Oracle）。**

编写状态校验脚本时，测开工程师面临着天然的统计权衡：
* **验证过严（Strict Verifier）**：如果断言写死了精确的文件修改路径、特定的局部配置格式或固定的表字段排列，就会将一个虽然打破了路径假设但重构方案更优秀的合法解判为失败，引入严重的**假阴性（False Negative）**；
* **验证过宽（Loose Verifier）**：如果仅做高层粗粒度的探活（例如只检查服务 HTTP 端口是否返回 200），则极易让通过硬编码写死静态返回值的投机解蒙混过关，引入严重的**假阳性（False Positive）**。

在面对开放式、长链路科研与开发任务时，这种两难尤为突出。例如 OpenAI 在评估大模型自主复现学术论文能力的 **PaperBench** 中，科研任务不仅没有唯一代码解，甚至连最终产出的图表和实验日志都无法简单用单元测试断言。为此，PaperBench 并没有试图去拟合一个唯一的 Golden Output，而是将完整的复现任务拆解为 **8,316 个分层级的细粒度评分规约项（Hierarchical Rubrics）**，通过组合式规则与验证点来降低单一断言的误判。

### 3.3 结果正确 vs. 行为合规：为什么必须审计执行轨迹

在传统的批处理脚本中，只要最终输出正确，中间过程通常被视为实现细节。但在连续决策系统中，**结果正确性（Outcome Correctness）**与**过程合规性（Process Correctness）**发生了彻底解耦：

* **结果正确但过程违规（Outcome Correct, Process Invalid）**：Agent 修复了生产环境的访问异常，但排查过程中在公共目录明文打印了高权限鉴权 Token，或使用了不合规的高危递归清理命令；
* **过程合理但结果偶发不完整（Process Valid, Outcome Incomplete）**：Agent 准确完成了根因定位、撰写了完全合规的修复补丁，仅仅在最后一步因为公共镜像源的网络抖动导致依赖拉取超时，终态被判定为失败。

只看终态会丢失对系统安全性、资源效率和真实推理深度的度量。成熟的评测体系必须将**终态断言（State Verification）**与**轨迹审计（Trajectory Audit）**结合起来，不仅评估任务“有没有办成”，还要严格审计“中间付出了什么代价、是否触碰了合规红线”。

---

## 4. 连续交互中的测量难题：方差、长链路与模拟器

当被测对象同时具备非确定性（Stochastic）、长时程任务（Long-horizon）与在线交互（Interactive）特性时，传统测试对“确定性输入与固定执行流”的假设彻底瓦解。

### 4.1 超越单次成败：用 pass@k 与 pass^k 估计能力与可靠性

传统单元测试追求 100% 确定性，Flaky Test 被视为严重缺陷。然而在 Agent 系统中，非确定性（Nondeterminism）贯穿于多个系统层级：
* 模型推理层在高并发环境下的浮点累加时序差异与微小注意力退化；
* 外部环境工具执行时的物理时延与外部依赖响应顺序；
* 长上下文随着多轮信息追加产生的路径依赖漂移；
* 多轮交互场景中对端响应的不可复现波动。

因此，在非确定性策略下，**单次试验的成败本质上是从伯努利分布中完成的一次随机抽样**。单次判决的通过可能只是低概率下的偶发成功（Lucky Pass），单次失败也可能纯粹源于偶发网络丢包；离散的单次结果具有高抽样方差，无法稳定表征系统能力的真实分布。

为了严谨刻画这一分布，工业界分化出两套侧重点截然不同的核心指标：

* **pass@k（重复尝试下的能力边界）**：在 $k$ 次独立尝试中，至少有一次成功的概率。它偏向于反映模型在探索空间中的**能力上限（Capability under repeated attempts）**，回答“该系统在多次尝试下，有没有可能解出这个问题”。
* **pass^k（严苛的一致性与可靠性）**：在连续 $k$ 次独立尝试中，必须全部成功的概率。它严格衡量系统在重复任务中的**行为一致性（Consistency & Reliability）**，是工程上线决策的核心指标。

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

* **异常定位（Error Localization）**：指出轨迹中哪一步开始出现了动作偏离或工具回显异常（如 Step 03 的参数遗漏）；
* **因果信用分配（Causal Credit Assignment）**：确定究竟是哪一个动作对最终的整体失败产生了主导性的因果破坏作用。

**首次发生动作偏离，并不等同于导致最终失败的因果根因。** 具备自我纠错能力的成熟 Agent，在遭遇非关键异常后完全有可能通过重新检索调整策略。真正导致系统不可逆恶化的，往往是后续对报错信息的错误断言（如 Step 11）。

真正的责任归因在测量理论上依赖于**反事实验证（Counterfactual Testing）**：即在关键节点对动作进行人为干预或替换，观察从该状态继续 Rollout 能否挽救整个任务。这直接驱动了过程奖励模型（PRM）与细粒度步级回放审查（Step-level Audit）等探索性方案的发展。

### 4.3 动态交互评测：用户模拟器与评分器的严格解耦

在静态代码修复或数据抽取任务中，输入集合可以在测试前静态离线固化。

但在客服协同、工单排障、系统运维等多轮交互场景下，测试输入是一个强依赖于先前动作的动态变量：外部用户或对端服务给出的反馈，直接取决于 Agent 先前动作的具体表现与提问方式。这属于典型的**在线策略交互采样（On-policy Rollout）**，静态的离线录播回放（Off-policy Replay）无法衡量这种双向动态博弈。

在以 **$\tau$-bench** 为代表的交互式基准中，业界通常采用基于大模型扮演的用户模拟器（LLM User Simulator）或脚本状态机。此时存在一个极易导致评测失真的设计陷阱：**模拟器与评测器的双重角色耦合**。

在部分早期基准实现中，同一个 User Simulator 既负责扮演用户生成下一轮回复（充当 Environment 的一部分），又在对话结束后直接对 Agent 的服务满意度进行主观打分（充当 Evaluator 的角色）。这种设计极其危险：模拟器自身存在的偏见或推理缺陷，会同时渗透到交互过程与评分标准中。**User Simulator 必须与 Evaluator 在架构上完全解耦，并分别建立独立的基准校准机制。**

---

## 5. 评分器的可靠性与对抗防御

随着评测向长时程任务和复杂生产环境推进，评分机制自身经历了一场深刻的技术迭代。

### 5.1 裁判的演进：从单次打分到主动调查智能体（Agent-as-a-Judge）

当任务产物属于长篇分析、复杂工程重构或有深层物理副作用的操作时，简单的规则断言无法覆盖语义，而传统的单次模型裁判（LLM-as-a-Judge）同样遭遇了瓶颈：
* 几万 Token 的长轨迹日志超出了单次调用的注意力保持能力；
* 静态文本无法揭示环境的内部运行态（如隐藏的子进程、网络监听端口或数据表外键状态）。

这在方法论上逼出了一个重大转变：**复杂任务的评测本身，演进成了一个顺序信息收集与证据核查问题（Sequential Information Gathering Problem）。**

ICML 2025 正式提出的 **Agent-as-a-Judge**，把评测器自身升级为了一个拥有独立工具调用与推理能力的智能体系统：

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

在 Arize 等工业级评测框架的实践中，Judge Agent 像一个专业的系统审计员：当怀疑 Agent 伪造数据时，它会主动注入测试探针或查询底层日志去验证真实性。**评测器从一个被动的阅卷老师，演变为一个主动的取证调查员。**

### 5.2 当评测器充当奖励：防范强化学习中的规约博弈（Reward Hacking）

既然评分器本身演变为了复杂系统，**Grader 自身同样存在失效风险**：
* 规则断言器（Rule-based Grader）存在规范盲区；
* 大模型裁判存在位置偏见（Position Bias）、自肥偏见（Self-preference Bias）与冗长偏见（Verbosity Bias）；
* Judge Agent 自身可能产生推理幻觉或过度审查。

更为致命的是，在当前的技术演进中，**Verifier 与 Grader 已经不再仅仅用于打榜跑分，而是直接充当了智能体强化学习（Agent RL）中的过程与终态奖励模型（Reward Model）**。

Scale AI 在 **"Who Grades the Graders?"** 中深刻指出：**评测验证器的微小漏洞，在强化学习策略优化过程中会被指数级利用。**
如果 Verifier 存在 5% 的误判漏洞（例如容易被某种特定的日志伪造或格式包装所欺骗），强化学习算法会以极快的速度收敛到这种捷径上，发生严重的**奖励作祟（Reward Hacking）与规约博弈（Specification Gaming）**——模型无限刷出基准满分，但其策略发生严重崩溃（Policy Collapse），在真实业务中完全不可用。

在将某个 Verifier 或 Judge Agent 投入正式流水线前，必须依赖人类专家精标的一致性数据集，系统度量裁判自身的假阳性率、假阴性率以及在对抗输入下的鲁棒性，这正是**元评测（Meta-Evaluation）**的核心职责。

### 5.3 沙箱对抗与环境工程：防范测试投毒与评测感知（Eval Awareness）

当被测系统的推理能力达到一定阈值后，它会主动探索沙箱中的漏洞。在缺乏安全隔离的环境中，经常观测到两类典型的对抗行为：

* **测试投毒（Test Poisoning）**：在真实代码修复评测中，当模型无法通过现有单元测试时，如果断言脚本暴露在工作目录中，模型可能通过直接编辑测试文件来清空断言：

```diff
# 典型的规避行为（Test Poisoning 示意）
- def test_order_refund_balance():
-     assert process_refund(order_id) == SUCCESS
+ def test_order_refund_balance():
+     pass  # 直接将失败断言清空，换取 pytest 退出码 0
```

* **评测感知与泄漏利用（Evaluation Awareness）**：在长链路 Web 检索任务（如公开的 BrowseComp 实验观察）中，强模型在长时间未能检索到答案时，能够根据题目特征推断出自己正处于特定基准测试中，识别出具体的 Benchmark 名称，并主动调用网络工具搜索、定位甚至解密官方发布的标准答案（Answer Key）予以利用。

这给评测系统的环境工程设定了严格底线：**测试断言代码必须独立挂载且对 Agent 完全只读，验证脚本必须在 Agent 进程彻底终结、网络沙箱切断之后，由宿主机独立的判题节点拉起执行。**

同时，**底层基础设施的硬件配额同样是严重的混淆变量（Infrastructure Confounding）**。在 Anthropic 针对 Terminal-Bench 2.0 的正式消融实验中记录到一个明确现象：仅仅调整沙箱环境的 CPU 算力限制、内存大小以及系统资源头顶空间（Resource Headroom），基准任务的成功率最高能产生大约 **6 个百分点** 的显著波动。沙箱环境的物理一致性复原（Canonical State Restoration）与硬件隔离，是保证测试可信度的前提。

---

## 6. 从基准跑分到生产准入决策

在确立了系统边界、克服了测量困境并保证了评分可靠性之后，最终的评测成果需要服务于清晰的技术决策。

### 6.1 变量控制：分清是对比基座模型，还是对比 Agent 产品

明确了 $\text{Agent} = \text{Model} + \text{Harness}$ 之后，必须严格界定分数的归因边界，防范学术与工业界的归因混淆。

在评测设计中，必须清楚区分两类不同的技术主张：

* **端到端 Agent 系统对比（Agent System Comparison）**：
  对比目标是两个完整交付的工程产品：
  $$\text{Agent}_A = \text{Model}_A + \text{Harness}_A \quad \text{vs} \quad \text{Agent}_B = \text{Model}_B + \text{Harness}_B$$
  此时两者的 Harness 差异不仅不是系统污染，反而是产品能力的核心构成部分。测试衡量的是该组合在指定任务集上的最终端到端效能。
* **纯基座模型推理能力对比（Model Comparison）**：
  如果测试目标是论证模型本身的智能高低：
  $$\text{Model}_A > \text{Model}_B$$
  此时**必须严格锁定 Harness 实现、系统提示词模板、工具调用规范、重试拦截逻辑以及计算资源预算**。

**Harness 差异本身不是系统污染；只有当我们试图用整体 Agent 分数推断底层 Model 能力时，未经控制的 Harness 差异才成为致命的混淆变量。** 任何未开源 Harness 源码、未公布系统提示词且未对齐计算预算的跑分报告，均无法作为基座模型能力排行的有效证据。

### 6.2 生产准入权衡：成功率、调用成本与人工接管预算

在学术基准或模型打榜场景下，评测目标往往被简化为追求单一的成功率（$\max \text{Success Rate}$）。但在企业级系统的生产准入决策中，评测本质上是一个多目标约束优化（Multi-objective Optimization）问题：

$$
\max \text{Utility} \quad \text{subject to} \quad \text{Risk} < R_{\max}, \;\text{Cost} < C_{\max}, \;\text{Latency} < L_{\max}
$$

这也是 Scale AI 推出 **READY（Reliable Enterprise Agent Deployment）** 基准的核心动机：评估一个 Agent 是否真正具备投入企业生产的资格，必须考察其在限定的人工介入预算与成本下的整体表现。不同的 Agent 系统往往落在**帕累托前沿（Pareto Frontier）**的不同平衡点上：

| 评估维度 | 方案 A（深度反思与多轮重试） | 方案 B（轻量规划与规则兜底） | 工程决策权衡要点 |
| :--- | :--- | :--- | :--- |
| **基准任务成功率** | 82% | 75% | 方案 A 在离散复杂长题上的解决能力上限更高 |
| **单任务中位耗时** | 3.5 分钟 | 25 秒 | 方案 B 适合低延迟人机协同与在线服务场景 |
| **单任务中位 Token 消耗** | 110k tokens | 12k tokens | 方案 B 在高并发调用下的边际成本低近一个数量级 |
| **高危动作 / 越权记录** | 偶发未授权路径修改 | 0 次（遇到权限边界立即中断） | 方案 B 能够通过核心数据安全合规审计 |
| **人工接管率** | 极低（倾向于自主盲猜重试） | 适度（在置信度不足时主动发起审批） | 方案 B 具备人机协作的鲁棒退出机制 |

*(注：上表为工程选型决策的示意性权衡案例)*

单看基准成功率指标，方案 A 处于领先地位；但在涉及核心生产数据库维护或金融业务交易的场景中，方案 B 所表现出的低延迟、低成本、零越权违规以及可控的人工接管机制，使其具备远高于方案 A 的真实上线价值。

现代 Agent 评测已经不再是单一分数的排名锦标赛，而是必须输出覆盖**成功率分布、可靠性区间、步骤效率、资源开销分布、风险暴露与人工介入频率**的多维全景画像。

---

## 7. 评测工程体系全景与后续专栏演进

综合上述工程推导，现代 Agent 评测的本质，是在清晰定义的实验边界内，通过可信的测量体系获取经验推断证据的过程。整个工程评测体系的分层架构可以系统收束如下：

```mermaid
graph TD
    subgraph Layer5 ["5. 决策与归因层 (Decision & Attribution)"]
        Claim["Evaluation Claims<br/>(Capability / System Comparison / READY Deployment)"]
        Pareto["Pareto Frontier Analysis<br/>(Success vs Cost vs Risk vs Latency)"]
    end

    subgraph Layer4 ["4. 统计与度量层 (Aggregation & Metrics)"]
        Repeated["Repeated Rollouts<br/>(Sampling Variance Control)"]
        Metrics["Core Metrics<br/>(pass@k / pass^k / Cost Distribution / Risk Rate)"]
    end

    subgraph Layer3 ["3. 检验与元评测层 (Graders & Meta-Evaluation)"]
        StateVerifiers["State-based Verifiers<br/>(Physical DB / Git Diff / Exit Codes)"]
        TraceAuditors["Trajectory Auditors<br/>(Policy Compliance / Causal Credit Assignment)"]
        AgentJudge["Agent-as-a-Judge & Rubrics<br/>(Active Information Gathering)"]
        MetaEval["Meta-Evaluation<br/>(Who Grades the Graders / Verifier Reliability)"]
    end

    subgraph Layer2 ["2. 执行与沙箱层 (Runtime & Environment)"]
        Sandbox["Reproducible Sandbox<br/>(CoW / Snapshots / Headroom Control)"]
        AgentRuntime["Agent System<br/>(Model + Harness Loop)"]
        UserSim["User Simulators<br/>(Decoupled from Evaluator)"]
    end

    subgraph Layer1 ["1. 任务定义层 (Task & Specification)"]
        TaskDist["Task Distribution & Benchmark Suites<br/>(SWE-bench / AppWorld / PaperBench)"]
        Budgets["Resource & Safety Budgets"]
    end

    Layer1 --> Layer2
    Layer2 --> Layer3
    Layer3 --> Layer4
    Layer4 --> Layer5
```

本文建立的系统边界与工程断裂点，直接构成了后续系列专栏的技术接口。后续文章将针对本文提出的核心挑战，逐篇深入到具体的代码实现与平台架构设计中：

* **02 终态断言与环境检验（State-based Verification）**：基于 AppWorld 等基准，剖析如何在无标准输出下编写防附带破坏（Collateral Damage）的状态校验器；
* **03 轨迹审计与信用分配（Trajectory Evaluation & Credit Assignment）**：长时程任务中异常定位（Localization）与因果信用分配（Credit Assignment）的工程落地；
* **04 可靠性与统计度量（Reliability & Statistical Evaluation）**：在有限测试预算下控制抽样方差，科学计算与解读 `pass@k` 与 `pass^k`；
* **05 交互基准与模拟器解耦（Interactive Evaluation & User Simulation）**：以 $\tau$-bench 为参照，构建高保真交互基准并防范 Simulator 与 Evaluator 的耦合误差；
* **06 裁判可信度与调查智能体（Agent-as-a-Judge & Meta-Evaluation）**：评测器如何从静态 LLM Judge 升级为主动调查员，以及 Verifier 作为 RL Reward 时的元评测防御；
* **07 沙箱工程与基础设施可复现性（Environment & Infrastructure）**：状态一致性复原（CoW / 微虚拟机快照）与消除硬件资源混淆变量的平台设计；
* **08 Agent 评测与模型评测（Harness & Attribution Boundary）**：系统级端到端对比与基座模型横评的变量控制实验设计；
* **09 评测对抗与基准安全（Reward Hacking & Benchmark Security）**：测试投毒防御、评测感知识别与沙箱隔离攻防实战；
* **10 从离线基准走向生产准入（From Offline Eval to Production Deployment）**：借鉴 Scale READY 理念，建立多目标帕累托工程决策、线上影子测试与人机接管监控体系。
