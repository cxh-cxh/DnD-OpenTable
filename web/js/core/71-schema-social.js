// Slice: DM_TOOLS_SOCIAL 工具 schema（任务、NPC、分线、跨线传讯、进度时钟与角色）. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/tools-and-prompts.md
  const DM_TOOLS_SOCIAL = [
    {
      type: 'function',
      function: {
        name: 'quest',
        description: '任务。action: list/add/update/done/fail/delete。任务分类：main=剧本核心主线，side=NPC 委托支线；一个剧本可以有多个串行主线任务。add 时省略 category 会推断：有 giver 或 offer 为 side，否则 main；要纠正用 update 的 category。NPC 委托用 add 写 giver 和 stages（一行一段）；update 用 stage（序号或文本）+ stage_status 推进，最后一段自动归档。向人类当面发布时用 offer:true：只生成聊天委托卡，不阻塞回合；玩家通过主输入框回复，发送后你按实际表态用 update 设 active 或 declined。AI 先 call_player 再直接 add 为 active。多目标用 targets + stages 里的 {target} 拆成每个目标一个阶段。分线会为共享任务建立 rootId 分支；汇合/移动时系统自动合并所有分支，任务列表对玩家和 AI 一致。若合并出现剧情互斥（同一阶段完成/失败、不同后续 D/E），用 update 裁决；系统同步卡不表示队伍交换了情报。默认只让当前线在场角色知情；share 分享给当前线人类；global 为全队可见。notes 仅 DM。',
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
        description: '管理 NPC 记录。action: list / add / set / delete。态度用 friendly / neutral / hostile / suspicious / afraid 等，变化后立即写回。',
        parameters: {
          type: 'object',
          properties: {
            action: { type: 'string', enum: ['list', 'add', 'set', 'delete'] },
            id: { type: 'string' },
            name: { type: 'string' },
            attitude: { type: 'string' },
            location: { type: 'string' },
            notes: { type: 'string' },
            status: { type: 'string', description: 'alive / dead / missing / ...' },
            agenda: { type: 'string' },
            next_action_at: { type: 'string' },
            in_scene: { type: 'boolean', description: 'NPC 是否在当前线场景中；为 true 时世界引擎不会移动或杀死他们' }
          },
          required: ['action']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'thread',
        description: '管理分线。当前线是玩家所在的线；其他有 AI 角色的地点是支线。action: list / create / split / move / merge / close / wait / wake / summarize / pending。wait 是**角色级**挂起：用 character_ids 指定休息/阅读/赶路的角色（all_present:true 表示全队），传 activity + to_day/to_minute 或 advance_minutes；线 clock 不前进，等待中的角色不再被 call_player / ask_party 调用，但同线其他 active 角色继续跑心跳。轮值守夜只让睡觉的角色 wait。主线玩家 wait 时同线 AI 仍会行动，主线 tick 不能超过玩家 until；循环结束后主线和 world 推到 until，生成“等待结束”提示。主线 24 小时以上的长跳用 request_time_skip。wake 用 character_ids 提前叫醒指定角色（省略则叫醒本线所有等待角色），可传 at_day/at_minute 或 advance_minutes；interruptible:false 的等待只能用 wait clear。调度器每次选时间最早的线，处理完重新排序；没有每轮支线条数上限。支线落后时可以追到主线前沿；从同刻起单次 tick 最多 60 分钟，最多领先 60 分钟，更长活动用 wait。pending 用于记录支线待结算行动：传 text 追加，传 pending_id + status 结算，传 clear 清空；不传则列出。同一角色只能属于一条线；拆分和汇合在拍边界生效。玩家去找 AI 时用 move 把玩家移入支线；AI 来找玩家时用 move 把 AI 移入主线；移动前先 set_scene 更新地点。新建支线的第一次心跳推迟到下一轮，不要用分线代替 AI 的回应；玩家让 AI 离开时先 call_player / ask_party，再 split / move。move / merge / close / split 会打断被移动角色的 wait 并记录原因；不会让人物回到过去：目标线或当前线会取相关线中较晚的时钟。move / merge / split 成功后会返回在场角色状态（HP/AC/状态/装备）；随后的第一次叙述要用可感知的细节带出这些状态，不要只报名字或逐条报数字。',
        parameters: {
          type: 'object',
          properties: {
            action: { type: 'string', enum: ['list', 'create', 'split', 'move', 'merge', 'close', 'wait', 'wake', 'summarize', 'pending'] },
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
            text: { type: 'string', description: 'pending 的待办文本' },
            pending_id: { type: 'string', description: '要结算的 pending id，例如 p1' },
            status: { type: 'string', enum: ['pending', 'resolved'], description: 'pending_id 的新状态' },
            clear: { type: 'boolean', description: '清空该线的 pending 或角色 wait；wait clear 省略 character_ids 时清空本线所有等待角色' },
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
        description: '跨线传讯。action: link/send/list/resolve/close。link 建立/更新/关闭通道；send 发送传讯；quest_ids 会由系统抓取发件人当前分支的完整任务线快照（不能手写阶段，一条最多 8 条任务线）；resolve 在收件人明确确认后用 accept/decline 处理任务线；list 查看通道和传讯。传讯只通过已建立的通道过界，不共享聊天、记忆或任务状态。收件人必须在自己的线确认：AI 用 call_player/ask_party，人类用主输入框。只有接受才执行 contact merge：只改收件人分支，保留发件人分支，不复制 notes/knownTo。Contact merge 终态优先于 active；终态互斥或收件人还有独有未完成阶段时写入冲突，交 DM 用 quest update 裁决。发件人必须明确同意分享完整任务线。',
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
        description: '管理进度时钟。action: list / set / delete。set 需要 name 和 value；max 默认 6，label 可选。时钟默认属于当前线；thread_id="global" 表示全局时钟。',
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
        description: '读取或修改角色卡。action: list / show / create / set / damage / heal / xp。set 的 path 用点号（如 combat.ac、spells.slots.1、combat.conditions）；damage/heal 的 amount 为正数。',
        parameters: {
          type: 'object',
          properties: {
            action: { type: 'string', enum: ['list', 'show', 'create', 'set', 'damage', 'heal', 'xp'] },
            id: { type: 'string', description: '角色 id' },
            path: { type: 'string', description: 'set 用的点号路径' },
            value: { description: 'set 的新值' },
            amount: { type: 'integer', description: 'damage/heal/xp 的数量' },
            name: { type: 'string' },
            race: { type: 'string' },
            class: { type: 'string' },
            level: { type: 'integer' },
            abilities: { type: 'object', description: 'create 时的六项属性' },
            controller: { type: 'string', enum: ['human', 'ai', 'dm'], description: 'create 时的控制者' }
          },
          required: ['action']
        }
      }
    },
  ];
