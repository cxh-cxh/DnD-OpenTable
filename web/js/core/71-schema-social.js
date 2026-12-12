// Slice: DM_TOOLS_SOCIAL 工具 schema（任务、NPC、分线、跨线传讯、进度时钟与角色）. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/tools-and-prompts.md
  const DM_TOOLS_SOCIAL = [
    {
      type: 'function',
      function: {
        name: 'quest',
        description: '任务。action: list/add/update/done/fail/delete。任务分类：main=剧本核心主线，side=NPC 委托支线；一个剧本可以有多个串行主线任务。add 时省略 category 会推断：有 giver 或 offer 为 side，否则 main；要纠正用 update 的 category。NPC 委托用 add 写 giver 和 stages（一行一段）；update 用 stage（序号或文本）+ stage_status 推进，最后一段自动归档。向人类当面发布时用 offer:true：只生成聊天委托卡，不阻塞回合；玩家通过主输入框回复，发送后你按实际表态用 update 设 active 或 declined。AI 先 `round open` 再直接 add 为 active。多目标用 targets + stages 里的 {target} 拆成每个目标一个阶段。分线会为共享任务建立 rootId 分支；汇合/移动时系统自动合并所有分支，任务列表对玩家和 AI 一致。若合并出现剧情互斥（同一阶段完成/失败、不同后续 D/E），用 update 裁决；系统同步卡不表示队伍交换了情报。默认只让当前线在场角色知情；share 分享给当前线人类；global 为全队可见。notes 仅 DM。',
        parameters: {
          type: 'object',
          properties: {
            action: { type: 'string', enum: ['list', 'add', 'update', 'done', 'fail', 'delete'] },
            id: { type: 'string', description: '任务 id；add 可省略' },
            title: { type: 'string' },
            category: { type: 'string', enum: ['main', 'side'], description: 'main=剧本核心主线；side=NPC 委托支线；省略时按 giver/offer 推断；list 可按类别过滤' },
            status: { type: 'string', description: 'offered/active/completed/failed/abandoned/declined；list 可 all' },
            objective: { type: 'string', description: '玩家可见目标' },
            giver: { type: 'string', description: '委托人 NPC；有 giver 的委托默认 side' },
            stages: { type: 'string', description: '阶段目标，一行一段；也可用 | 分隔' },
            targets: { type: 'string', description: '多目标清单，逗号/顿号分隔；stages 用 {target} 占位，展开为并行子目标' },
            offer: { type: 'boolean', description: '生成聊天委托卡，不阻塞回合；卡片只把接受/拒绝句子填入玩家输入框，玩家发送后由 DM 用 update 设 active/declined；AI 线不要用' },
            stage: { type: 'string', description: '阶段序号或文本' },
            stage_status: { type: 'string', enum: ['pending', 'active', 'done', 'failed'] },
            share: { type: 'boolean', description: '分享给当前线人类' },
            reward: { type: 'string' },
            xp: { type: 'integer', minimum: 0, description: '任务完成奖励 XP（完成本身不自动发 XP，需在 round resolve / character xp 显式按 quest_id 领取）' },
            sessions: { type: 'string', description: '任务预计跨的 session id，逗号分隔（如 s1,s2）；仅提示/检索，不自动发 XP' },
            xpScope: { type: 'string', enum: ['party', 'participants', 'ids'], description: '任务 XP 默认领取范围：party=全队（默认），participants=本轮参与者，ids=显式名单' },
            notes: { type: 'string', description: '仅 DM' },
            thread_id: { type: 'string', description: '所属线；省略=当前线，global=全队' }
          },
          required: ['action']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'npc',
        description: '管理 NPC 记录。action: list / add / set / damage / heal / delete。态度用 friendly / neutral / hostile / suspicious / afraid 等，变化后立即写回。add 可用 session_enemy_id 复制当前 session 关键敌人的精确 statblock，或用 fallback_role + 实际 hp/ac/attacks 从 fallback 范围生成；敌人实例带 tags:["enemy"] 与 HP/AC/攻击/状态追踪。战斗敌人默认是临时的：HP 降到 0 或 status 设为 dead 时自动从 NPC 列表移除；fallback_role 创建的随机敌人还会在整场战斗 round close 时移除。命名反复出现的反派用 persistent:true 保留。set 更新 conditions 与 status 等字段。',
        parameters: {
          type: 'object',
          properties: {
            action: { type: 'string', enum: ['list', 'add', 'set', 'damage', 'heal', 'delete'] },
            id: { type: 'string' },
            name: { type: 'string' },
            attitude: { type: 'string' },
            location: { type: 'string' },
            notes: { type: 'string' },
            status: { type: 'string', description: 'alive / dead / missing / ...' },
            agenda: { type: 'string' },
            next_action_at: { type: 'string' },
            in_scene: { type: 'boolean', description: 'NPC 是否在当前线场景中；为 true 时世界引擎不会移动或杀死他们' },
            session_enemy_id: { type: 'string', description: '当前 session 的 keyEnemies 中某个关键敌人的 id（形如 s1-guards）；精确复制其 statblock。与 fallback_role 互斥；无 sessionPlan 时拒绝。' },
            fallback_role: { type: 'string', enum: ['minion', 'standard', 'elite', 'boss'], description: '从当前 session 的 fallback.enemy[role] 取范围；必须同时提供 hp/ac/attacks 实际值，系统校验落在范围内后创建，不自动随机。与 session_enemy_id 互斥；无 sessionPlan 时拒绝。' },
            count: { type: 'integer', minimum: 1, maximum: 24, description: '创建多个实例（id 后缀 -1、-2…）；默认取 keyEnemy.count 或 1。' },
            hp: { type: 'integer', minimum: 0, description: 'HP（add/fallback_role 时）；创建后 hp.current=hp.max。' },
            ac: { type: 'integer', minimum: 0, description: '护甲等级 AC。' },
            attacks: { type: 'array', description: '攻击列表 [{ name, bonus, damage }]；最多 12 条。', items: { type: 'object', properties: { name: { type: 'string' }, bonus: { type: 'integer' }, damage: { type: 'string' } }, required: ['name', 'bonus', 'damage'] } },
            cr: { type: 'number', minimum: 0, description: '挑战等级 CR（难度参考）。' },
            xp: { type: 'integer', minimum: 0, description: 'XP（难度参考，不自动发放）。' },
            role: { type: 'string', enum: ['minion', 'standard', 'elite', 'boss'], description: '敌人档位角色。' },
            persistent: { type: 'boolean', description: '为 true 时保留在 NPC 列表：被击败或战斗结束也不自动移除，适合反复出现的命名反派。默认 false。' },
            conditions: { type: 'array', items: { type: 'string' }, description: '状态列表，例如 prone / restrained / poisoned / grappled。' },
            amount: { type: 'integer', minimum: 0, description: 'damage/heal 的数值。' }
          },
          required: ['action']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'thread',
        description: '管理分线。当前线是玩家所在的线；其他有 AI 角色的地点是支线。action: list / create / split / move / merge / close / wait / wake / summarize / pending。wait 是**角色级**挂起：用 character_ids 指定休息/阅读/赶路的角色（all_present:true 表示全队），传 activity + to_day/to_minute 或 advance_minutes；线 clock 不前进，等待中的角色不再被 `round open` 调用，但同线其他 active 角色继续跑心跳。轮值守夜只让睡觉的角色 wait。主线玩家 wait 时同线 AI 仍会行动，主线 tick 不能超过玩家 until；循环结束后主线和 world 推到 until，生成“等待结束”提示。主线 24 小时以上的长跳用 request_time_skip。wake 用 character_ids 提前叫醒指定角色（省略则叫醒本线所有等待角色），可传 at_day/at_minute 或 advance_minutes；interruptible:false 的等待只能用 wait clear。调度器每次选时间最早的线，处理完重新排序；没有每轮支线条数上限。支线落后时可以追到主线前沿；从同刻起单次 tick 最多 60 分钟，最多领先 60 分钟，更长活动用 wait。pending 用于记录支线待结算行动：传 text 追加，传 pending_id + status 结算，传 clear 清空；不传则列出。同一角色只能属于一条线；拆分和汇合在拍边界生效。玩家去找 AI 时用 move 把玩家移入支线；AI 来找玩家时用 move 把 AI 移入主线；移动前先 set_scene 更新地点。新建支线的第一次心跳推迟到下一轮，不要用分线代替 AI 的回应；玩家让 AI 离开时先 `round open`，再 split / move。move / merge / close / split 会打断被移动角色的 wait 并记录原因；不会让人物回到过去：目标线或当前线会取相关线中较晚的时钟。move / merge / split 成功后会返回在场角色状态（HP/AC/状态/装备）；随后的第一次叙述要用可感知的细节带出这些状态，不要只报名字或逐条报数字。',
        parameters: {
          type: 'object',
          properties: {
            action: { type: 'string', enum: ['list', 'create', 'split', 'move', 'merge', 'close', 'wait', 'wake', 'continue', 'summarize', 'pending'] },
            thread_id: { type: 'string', description: '目标线 id；move/close/wait/wake/summarize/pending 使用' },
            name: { type: 'string', description: '新线名称' },
            location: { type: 'string' },
            region: { type: 'string' },
            character_ids: { type: 'array', items: { type: 'string' }, description: '要移动/拆分/挂起/叫醒的角色 id；wait/wake 可省略（wait 按线内默认，wake 默认叫醒本线所有等待角色）' },
            all_present: { type: 'boolean', description: 'wait 时让目标线全部在场角色一起休息；忽略 character_ids' },
            from_thread_id: { type: 'string' },
            into_thread_id: { type: 'string' },
            summary: { type: 'string' },
            activity: { type: 'string', description: 'wait 的活动描述，例如“在磨坊休息”“读日志”“赶路去北门”' },
            to_day: { type: 'integer', minimum: 1, description: 'wait 的结束日' },
            to_minute: { type: 'integer', minimum: 0, maximum: 1439, description: 'wait 的结束分钟' },
            advance_minutes: { type: 'integer', description: 'wait/wake 使用：从现在起多少分钟后结束/打断' },
            interruptible: { type: 'boolean', description: 'wait 是否允许事件/wake/merge 打断；默认 true' },
            at_day: { type: 'integer', minimum: 1, description: 'wake 的打断日；省略时用当前线时钟/主线前沿推定' },
            at_minute: { type: 'integer', minimum: 0, maximum: 1439, description: 'wake 的打断分钟' },
            reason: { type: 'string', description: 'wait/wake 的原因或打断事件' },
            note: { type: 'string', description: 'continue/覆盖等待时的审计备注' },
            text: { type: 'string', description: 'pending 的待办文本' },
            pending_id: { type: 'string', description: '要结算的 pending id，例如 p1' },
            status: { type: 'string', enum: ['pending', 'resolved'], description: 'pending_id 的新状态' },
            clear: { type: 'boolean', description: '清空该线的 pending 或角色 wait；wait clear 省略 character_ids 时清空本线所有等待角色' },
            force: { type: 'boolean', description: 'continue 时即使资源仍低于阈值也强制继续；必须带 note' },
            self_sufficient: { type: 'boolean', description: '24 小时以上的 wait 必须为 true：角色有旅店/补给/庇护；主线会自动提交时间跳跃' },
            character_id: { type: 'string', description: 'pending 关联的角色 id；wait/wake 也可用单个角色 id' }
          },
          required: ['action']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'contact',
        description: '跨线传讯。action: link/send/list/resolve/close。link 建立/更新/关闭通道；send 发送传讯；quest_ids 会由系统抓取发件人当前分支的完整任务线快照（不能手写阶段，一条最多 8 条任务线）；resolve 在收件人明确确认后用 accept/decline 处理任务线；list 查看通道和传讯。传讯只通过已建立的通道过界，不共享聊天、记忆或任务状态。收件人必须在自己的线确认：AI 用 `round open`，人类用主输入框。只有接受才执行 contact merge：只改收件人分支，保留发件人分支，不复制 notes/knownTo。Contact merge 终态优先于 active；终态互斥或收件人还有独有未完成阶段时写入冲突，交 DM 用 quest update 裁决。发件人必须明确同意分享完整任务线。',
        parameters: {
          type: 'object',
          properties: {
            action: { type: 'string', enum: ['link', 'send', 'list', 'resolve', 'close'] },
            link_id: { type: 'string', description: '通道 id；send/close/list 使用' },
            kind: { type: 'string', enum: ['courier', 'signal', 'telepathy', 'device', 'rendezvous', 'rumor'], description: '通道类型；send 内联创建通道时必须指定' },
            from_character_id: { type: 'string', description: '发件角色 id；省略时用当前线人类或 link 的端点' },
            to_character_id: { type: 'string', description: '收件角色 id' },
            direction: { type: 'string', enum: ['one_way', 'both'], description: '通道允许的方向；默认心灵/法器 both，其余 one_way' },
            mode: { type: 'string', enum: ['instant', 'travel', 'rendezvous'], description: 'instant 无旅途时间；travel 按分钟延迟；rendezvous 等收件人到达；send 内联时必须指定' },
            delay_minutes: { type: 'integer', description: 'travel 的延迟分钟；instant 忽略' },
            privacy: { type: 'string', enum: ['private', 'observed', 'public'], description: '两端目击者范围；默认 signal/rumor 为 public，其余 private' },
            fidelity: { type: 'string', enum: ['exact', 'distorted', 'summary'], description: '传讯保真度；影响 AI 记忆置信度' },
            receipt: { type: 'string', enum: ['none', 'failure', 'delivery'], description: '回执；MVP 只记录在 dispatch 上' },
            conditions: { type: 'string', description: '通道成立条件，例如结界、距离、路线、语言；DM 判定' },
            requires_item_a: { type: 'string', description: 'a 端必须携带的物品 id 或名称' },
            requires_item_b: { type: 'string', description: 'b 端必须携带的物品 id 或名称' },
            status: { type: 'string', enum: ['open', 'blocked', 'closed'], description: 'link 更新时使用' },
            body: { type: 'string', description: '发件人实际说/写的内容；不要代写 AI 或玩家没说的内容' },
            quest_ids: { type: 'array', items: { type: 'string' }, description: '要附带的完整任务线 id（仅 active/completed/failed）；系统自动快照全部阶段，最多 8 条；不含 notes/knownTo' },
            dispatch_id: { type: 'string', description: 'resolve/list 使用的传讯 id' },
            decision: { type: 'string', enum: ['accept', 'decline'], description: '收件人明确确认后使用；accept 才执行 contact merge' },
            snapshot_ids: { type: 'array', items: { type: 'string' }, description: '只处理其中几条任务线；省略则处理全部 pending' },
            character_id: { type: 'string', description: '确认任务更新的角色 id；默认收件人' },
            anonymous: { type: 'boolean', description: '收件人看到的发件人为匿名；真实发件人仅 DM 可见' },
            note: { type: 'string', description: 'DM 备注或拒绝理由；不进入玩家 UI' },
            notes: { type: 'string', description: 'DM-only 备注' }
          },
          required: ['action']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'clock',
        description: '管理进度时钟。action: list / set / delete。set 需要 name 和 value；max 默认 6，label 可选。时钟默认属于当前线；thread_id="global" 表示全局时钟。只更新剧本已定义的时钟；不要创建剧本未定义的进度时钟，需要新倒计时用 flag / event / 任务阶段。事件/进度时钟的数值是内部裁决状态；不要直接向玩家报 value/max 或分数，用可感知的迹象描述进度。',
        parameters: {
          type: 'object',
          properties: {
            action: { type: 'string', enum: ['list', 'set', 'delete'] },
            name: { type: 'string' },
            value: { type: 'integer' },
            max: { type: 'integer' },
            label: { type: 'string' },
            thread_id: { type: 'string', description: '所属线 id；省略时用当前线，global 表示全局时钟' }
          },
          required: ['action']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'character',
        description: '读取或修改角色卡。action: list / show / create / set / damage / heal / status / xp / levelup / revive。set 的 path 用点号（如 combat.ac、spells.slots.1、combat.conditions）；inventory/equipment 不能走 set，必须用 inventory 工具；damage/heal 的 amount 为正数；status 用于任意状态名 + 简短描述 + 可选时限（status_action add/remove/list），系统只负责保存和到时移除，不解释状态语义；level/xp/progression 由升级/XP 工具管理，不能用 set 改；改 features/spells/abilities/combat.hp 必须带 note。xp 可指定 id/ids/all_present 目标与 event_id/quest_id/amount 来源；event_id 需显式 ids/all_present，quest_id 按 scope 发放（participants 需在 round 内），amount 覆盖来源 XP；手动 xp 不写 claim 或 session 合计。levelup 结算升级：人类或有待选时生成待确认卡，AI 且无待选时立即生效；有开启回合时拒绝。revive 只在非战斗时使用：目标必须 0 HP 或带 dead/dying/死亡/濒死；method 为 scroll/temple/dark_ritual/other，cost 必填；scroll 还必须给 item_id 并消耗一个带 revive 标签的物品；dark_ritual 会标记 Morkan Ash 并提示推进 ritual/siege。系统只清理死亡/昏迷、设置 HP 和写状态，不自动扣金币/法术位。',
        parameters: {
          type: 'object',
          properties: {
            action: { type: 'string', enum: ['list', 'show', 'create', 'set', 'damage', 'heal', 'status', 'xp', 'levelup', 'revive'] },
            id: { type: 'string', description: '角色 id；xp 时为单个目标' },
            status_action: { type: 'string', enum: ['add', 'remove', 'list'], description: 'status：add 添加、remove 移除、list 查看当前状态' },
            status_name: { type: 'string', description: 'status：任意状态名，例如 Poisoned / Bless / 中毒 / 目盲' },
            status_description: { type: 'string', description: 'status add：简短效果描述，例如“攻击与豁免 +1d4”“每回合结束 DC 11 CON 豁免”' },
            status_minutes: { type: 'integer', minimum: 0, description: 'status add：可选时限（分钟）；省略或 0 表示直到手动移除。到时由系统自动移除' },
            status_source: { type: 'string', description: 'status add：来源，例如 spell:bless / item:antidote / npc:spider' },
            ids: { type: 'array', items: { type: 'string' }, description: 'xp：多个目标角色 id（与 event_id 或手动发放配合）' },
            all_present: { type: 'boolean', description: 'xp：当前线所有在场且未等待的角色' },
            event_id: { type: 'string', description: 'xp：从当前 session 计划的关键事件发放；需显式 ids/all_present' },
            quest_id: { type: 'string', description: 'xp：从已完成任务发放；scope 决定范围' },
            scope: { type: 'string', enum: ['party', 'participants', 'ids'], description: 'xp：quest_id 的领取范围；participants 需在 round 内' },
            note: { type: 'string', description: 'xp：审计备注；set 改 features/spells/abilities/combat.hp 时必需的原因' },
            path: { type: 'string', description: 'set 用的点号路径；inventory/equipment 不可用，必须走 inventory 工具' },
            value: { description: 'set 的新值' },
            amount: { type: 'integer', description: 'damage/heal/xp 的数量；xp 时覆盖来源 XP' },
            method: { type: 'string', enum: ['scroll', 'temple', 'dark_ritual', 'other'], description: 'revive：复活方式；scroll 需 item_id，temple/dark_ritual 需 cost' },
            cost: { type: 'string', description: 'revive：本次复活支付的代价（卷轴/金币/钻石/仪式/承诺）；必填' },
            item_id: { type: 'string', description: 'revive scroll：要消耗的复活物品 id；物品必须有 revive 标签' },
            hp: { type: 'integer', minimum: 1, description: 'revive：复活后的当前 HP，默认 1' },
            name: { type: 'string' },
            race: { type: 'string' },
            class: { type: 'string' },
            level: { type: 'integer' },
            abilities: { type: 'object', description: 'create 时的六项属性（5e 兼容字段）' },
            attributes: { type: 'object', description: 'create 时的通用属性；与当前规则包的 attributes 对齐' },
            resources: { type: 'object', description: 'create 时的通用资源池，例如 { hp: { current, max } }' },
            skills: { type: 'object', description: 'create 时的通用技能数值，例如 { spot_hidden: 60 }' },
            controller: { type: 'string', enum: ['human', 'ai', 'dm'], description: 'create 时的控制者' }
          },
          required: ['action']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'companion',
        description: '管理 DM 控制的 NPC 队友（完整角色卡，和开局角色同结构）。join 把 NPC、offstage 归档或新卡加入当前线；leave 让队友离队，完整卡归档到 offstage 并写回轻量 NPC；update 调整忠诚/羁绊/任务钩子；list 查看当前与离队队友。NPC 队友不自动忠诚，逃跑/背叛由 DM 在回合边界裁决；同一角色只能在一线。',
        parameters: {
          type: 'object',
          properties: {
            action: { type: 'string', enum: ['list', 'join', 'leave', 'update'] },
            id: { type: 'string', description: '角色/归档 id；join 可省略' },
            npc_id: { type: 'string', description: 'join：从 state.npcs 提升' },
            name: { type: 'string', description: 'join：新建角色名' },
            race: { type: 'string' },
            class: { type: 'string' },
            level: { type: 'integer', minimum: 1, maximum: 20 },
            abilities: { type: 'object', description: '5e 兼容属性' },
            attributes: { type: 'object', description: '通用规则包属性' },
            resources: { type: 'object', description: '通用资源池' },
            skills: { type: 'object', description: '通用技能数值' },
            ac: { type: 'integer', minimum: 0 },
            hp: { type: 'integer', minimum: 1, description: 'join：新卡最大 HP' },
            loyalty: { type: 'string', enum: ['loyal', 'steady', 'wavering', 'hostile'] },
            bond: { type: 'string', description: '一句话剧情钩子：护送、复仇、还债' },
            quest_ids: { type: 'array', items: { type: 'string' } },
            public_note: { type: 'string', description: '玩家可见的同行理由' },
            dm_note: { type: 'string', description: '仅 DM 可见' },
            reason: { type: 'string', enum: ['dismissed', 'fled', 'betrayed', 'dead', 'captured', 'other'] },
            note: { type: 'string', description: 'leave/update 的审计备注' },
            location: { type: 'string' },
            stay_in_scene: { type: 'boolean', description: 'leave：NPC 是否仍留在当前场景' },
            attitude: { type: 'string' },
            thread_id: { type: 'string', description: 'join：目标线；默认当前线' },
            offstage: { type: 'boolean', description: 'list：同时列出 offstage 队友' }
          },
          required: ['action']
        }
      }
    },
  ];

  const DM_TOOLS_TRAVEL = [
    {
      type: 'function',
      function: {
        name: 'travel',
        description: '管理队伍的长途旅行。start 创建 journey 并把路线时长换算成参考分钟；路线进度只在 `round resolve` 的 travel_minutes 中推进，默认每轮 60 分钟，不创建 wait。安全旅行暂停生存消耗，24h+ 主线走时间跳跃；不安全旅行按正常资源消耗，并可能收到路点/低补给提示。遭遇由 DM 在下一轮开场用 roll_dice(secret) 按路线提示决定，系统不掷。旅途中要休息/守夜必须先 stop，再用 thread wait；到达由系统结算地点。',
        parameters: {
          type: 'object',
          properties: {
            action: { type: 'string', enum: ['start', 'status', 'stop', 'resume', 'cancel'] },
            thread_id: { type: 'string', description: '目标线 id；默认当前线' },
            to: { type: 'string', description: '目的地' },
            route_id: { type: 'string', description: 'world/routes 中的路线 id；省略时用 duration_minutes' },
            duration_minutes: { type: 'integer', minimum: 30, maximum: 43200, description: '路线的参考旅行分钟' },
            danger: { type: 'string', enum: ['safe', 'unsafe'], description: 'safe 需要 self_sufficient；unsafe 正常消耗资源并提示路点/补给' },
            leg_minutes: { type: 'integer', minimum: 30, maximum: 240, description: 'DM 参考的遭遇间隔（分钟）；系统不掷' },
            encounter_chance: { type: 'integer', minimum: 0, maximum: 100, description: 'DM 参考的每次遭遇概率；系统不掷' },
            waypoints: { type: 'array', description: '路线停靠点；stop:true 时系统在对应参考分钟发 waypoint notice', items: { type: 'object' } },
            self_sufficient: { type: 'boolean', description: '安全旅行必须 true' },
            supplies: { type: 'string', description: '补给描述，给 DM/玩家看' },
            reason: { type: 'string' },
            note: { type: 'string' }
          },
          required: ['action']
        }
      }
    },
  ];
