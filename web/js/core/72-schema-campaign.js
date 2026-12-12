// Slice: DM_TOOLS_CAMPAIGN 工具 schema（背包、商店、书籍、记忆与计划）. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/tools-and-prompts.md
  const DM_TOOLS_CAMPAIGN = [
    {
      type: 'function',
      function: {
        name: 'inventory',
        description: '管理角色背包。action: list / add / update / remove / consume / transfer / equip / unequip / annotate。物品字段：name（短名）、quantity（默认 1；同名同词条同描述的普通物品自动堆叠，装备/书籍不堆叠）、tags（短词条数组，如 武器/消耗品/信息/治疗）、slot（装备类型：weapon/armor/shield/accessory，普通物品省略）、description（世界内 1–2 句；装备的加值/减值与触发条件写 effects，不要只写在 description；信息物品必须自包含，地图用符号+图例+路线）、heal（可选的恢复生命效果，骰式如 2d4+2 或固定值）。带骰式 heal 的物品必须先用 roll_dice 掷出治疗量，再在 consume 时用 heal 传入本次数值；系统不代掷。固定值 heal 可直接 consume。带 heal 的物品不要再用 character heal 重复结算。consume/remove/transfer 用 count 指定数量：consume 默认 1，remove/transfer 默认整堆。射击/投掷需消耗弹药/投掷物；不足时不能执行；回收由 DM 结算。信息物品获得新信息时用 annotate 追加，保留原始记录；kind 用 inferred/confirmed/rumor/correction/other 区分推断、确认、传闻、更正、补充。装备/卸下必须由 DM 在确认状态允许后调用 equip/unequip；玩家不能直接改。装备字段：tier（0–5，仅 DM 内部节奏参考，禁止写进玩家叙述/物品描述）、weapon_type、damage（如 1d8、2d6、1d8+1）、damage_type、weapon_properties（finesse/light/heavy/two-handed/versatile/reach/thrown/ranged/ammunition/loading/special）、range、requirements（只支持 attributes 属性下限，如 {"attributes":{"str":13}}；没有职业限定）、effects（结构化效果，最多 12 条，如 [{"kind":"attack","value":"+1"}]）、price。有剧本预设时传 preset_id 复制预设数值，不要手抄；预设不会自动装备。装备的 effects 只作为参考，系统不自动改 AC/攻击总值；需要固化时由你用 character set 同步。属性不满足时 equip 会拒绝；只有特殊情况才 force:true 并附 note。只有同一场景中的角色或 NPC 才能交接物品；如果对方在另一地点、失联或无法接触，必须拒绝，不要调用 transfer。NPC 没有持久背包：NPC 给予物品用 add，物品交给 NPC 用 transfer 的 to_npc 或直接 remove。',
        parameters: {
          type: 'object',
          properties: {
            action: { type: 'string', enum: ['list', 'add', 'update', 'remove', 'consume', 'transfer', 'equip', 'unequip', 'annotate'] },
            character_id: { type: 'string', description: '物品当前持有者的角色 id；list 省略时列出全队' },
            item_id: { type: 'string', description: '物品 id；优先使用' },
            item_name: { type: 'string', description: '按名称查找物品；id 未知时使用' },
            name: { type: 'string', description: 'add/update 的物品名' },
            quantity: { type: 'integer', minimum: 1, maximum: 9999, description: 'add/update 的堆叠数量，默认 1；装备/书籍必须为 1' },
            duplicate: { type: 'boolean', description: 'add 时显式允许同名信息物品创建另一份实体副本；同一物品补充信息应改用 annotate/update' },
            count: { type: 'integer', minimum: 1, description: 'consume/remove/transfer 的数量；consume 默认 1，remove/transfer 默认整堆' },
            tags: { type: 'array', items: { type: 'string' }, description: '短词条，例如 ["消耗品","治疗"]' },
            slot: { type: 'string', enum: ['weapon', 'armor', 'shield', 'accessory'], description: '装备类型；设置后该物品可被装备/卸下' },
            tier: { type: 'integer', minimum: 0, maximum: 5, description: 'DM 内部装备层级 0–5；不要告诉玩家，不要写进物品 description' },
            weapon_type: { type: 'string', description: '武器类型，如 longsword / greatsword / shortbow / dagger / staff' },
            damage: { type: 'string', description: '武器基础伤害骰，如 1d8 / 2d6 / 1d8+1；系统不代掷，也不自动加总' },
            damage_type: { type: 'string', description: '伤害类型，如 slashing / piercing / bludgeoning / fire' },
            weapon_properties: { type: 'array', items: { type: 'string' }, description: '武器属性，如 ["heavy","two-handed"] / ["finesse","light"]' },
            range: { type: 'string', description: '射程，如 melee / 80/320' },
            requirements: { type: 'object', description: '属性需求 {"attributes":{"str":13}}；装备没有职业限定' },
            effects: { type: 'array', items: { type: 'object' }, description: '结构化效果，如 [{"kind":"attack","value":"+1"},{"kind":"damage","value":"+1d6","condition":"对亡灵"}]；仅作 DM 参考，不自动求和' },
            price: { type: 'integer', minimum: 0, description: '参考价格（gp），供商人和战利品使用' },
            preset_id: { type: 'string', description: 'add 时从 world/items/<id>.md 的 meta.item 发放预设物品；不自动装备' },
            force: { type: 'boolean', description: 'equip 时显式覆盖属性需求；必须同时给 note，系统会记审计' },
            note: { type: 'string', description: 'force 覆盖的原因，写入审计日志' },
            description: { type: 'string', description: '普通物品 1–2 句世界内描述；装备加值/条件写进 effects，不要只写在 description，也不要写 tier 数字；信息物品的完整内容写在这里' },
            heal: { type: 'string', description: 'add/update 的恢复生命效果（如 2d4+2 或 4）；骰式效果必须在 consume 时传入 roll_dice 已掷出的整数，系统不代掷；固定值可省略 consume 的 heal。带 heal 的物品不要再用 character heal 重复结算' },
            text: { type: 'string', description: 'annotate 的补充文本；必须自包含，不要依赖当前对话' },
            kind: { type: 'string', enum: ['inferred', 'confirmed', 'rumor', 'correction', 'other'], description: 'annotate 的信息类型：推断/确认/传闻/更正/补充' },
            to_character_id: { type: 'string', description: 'transfer 的目标角色 id' },
            to_npc: { type: 'string', description: 'transfer 的目标 NPC 名称（NPC 无持久背包）' },
            reason: { type: 'string', description: '消耗/移除的世界内原因，可选' }
          },
          required: ['action']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'shop',
        description: '以商品目录卡展示商人/店铺的当前货单。出现商人、摊位、店铺，或玩家询问价格/买卖/库存时使用。items 每项 {name, description, price}；price 写含单位的价格文本（2 gp / 5 sp），只写数字时按 gp。只展示，不扣钱、不增物、不改库存或价格；成交仍用 inventory（付款 consume，拿货 add/preset_id）。目录不持久化：常备货、缺货和涨价写在对应 NPC/地点世界文件里；不要把同一张表再写进正文。卡片会展示给玩家和 AI 玩家。',
        parameters: {
          type: 'object',
          properties: {
            vendor: { type: 'string', description: '商人/店主名字，如 Dagna Emberhand' },
            store: { type: 'string', description: '店铺/摊位名，如 Emberhand Smithy；省略时用 vendor' },
            location: { type: 'string', description: '地点，如 Greyford' },
            kind: { type: 'string', enum: ['sells', 'buys', 'services'], description: '目录类型：出售/收购/服务；默认 sells' },
            items: {
              type: 'array',
              description: '商品清单；每项 name/description/price',
              items: {
                type: 'object',
                properties: {
                  name: { type: 'string', description: '商品名' },
                  description: { type: 'string', description: '1 句世界内描述；不要写 tier 或 DM 内部信息' },
                  price: { type: 'string', description: '含单位的价格文本，如 2 gp / 5 sp；只写数字时按 gp' }
                },
                required: ['name', 'description', 'price']
              }
            },
            note: { type: 'string', description: '可选的库存/涨价/收购规则说明，1 句' }
          },
          required: ['vendor', 'items']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'book',
        description: '全局书籍与阅读。只用于需要持续阅读、可能跨分钟、且有 state.books 条目的书籍/长文档；纸条、便条、短笔记、账单、名单、几行字、地图角注等短内容不要用本工具，直接在本轮 round resolve 叙述里写出内容。action: define / list / start / status / resolve。define 用 book 对象定义或更新作品；副本通过 inventory add 的 book_id 添加；start 创建角色级阅读 wait；resolve 补全 discoveries。详见 DM_PROTOCOL 的“书籍与阅读”。',
        parameters: {
          type: 'object',
          properties: {
            action: { type: 'string', enum: ['define', 'list', 'start', 'status', 'resolve'] },
            book_id: { type: 'string', description: '作品 id' },
            book: { type: 'object', description: 'define 的作品对象：title/language/minutes/description/possible_effects/tags/check/save/on_complete/discoveries/repeatable/locations' },
            spec: { type: 'object', description: 'book 的别名，兼容旧调用' },
            all: { type: 'boolean', description: 'list 时返回全局书单' },
            character_ids: { type: 'array', items: { type: 'string' }, description: 'start 的参与者' },
            all_present: { type: 'boolean', description: 'start 时让当前线全部在场角色参与' },
            lead_character_id: { type: 'string', description: 'group 检定的领读者' },
            translator_id: { type: 'string', description: '懂书语言的翻译角色' },
            translator_name: { type: 'string', description: '翻译 NPC 名称' },
            translator_npc_id: { type: 'string', description: '翻译 NPC id，用于离场中断' },
            source: { type: 'string', enum: ['item', 'library', 'npc'], description: '阅读来源' },
            item_id: { type: 'string', description: 'source=item 的物品 id' },
            item_name: { type: 'string', description: 'source=item 的物品名' },
            location: { type: 'string', description: 'source=library 的地点' },
            source_npc_id: { type: 'string', description: 'source=npc 的 NPC id' },
            session_minutes: { type: 'integer', description: '本次阅读分钟数；省略时读到完成' },
            progress_mode: { type: 'string', enum: ['shared', 'own'], description: '多人共读默认 shared' },
            check_result: { type: 'string', enum: ['success', 'failure'], description: '阅读检定单值覆盖' },
            save_result: { type: 'string', enum: ['success', 'failure'], description: '完成豁免单值覆盖' },
            overrides: { type: 'object', description: '本次会话覆盖：check_dc/save_dc/check_modifier/save_modifier/check_mode/save_mode/check_results/save_results/note' },
            force: { type: 'boolean', description: '覆盖昏迷等状态限制；应带 note' },
            note: { type: 'string', description: '覆盖或中断原因' },
            character_id: { type: 'string', description: 'status/resolve 的目标角色' },
            discovery_id: { type: 'string', description: 'resolve 的发现 id' },
            discovery_text: { type: 'string', description: 'resolve 的发现正文' },
            discovery_kind: { type: 'string', enum: ['inferred', 'confirmed', 'rumor', 'correction', 'other'], description: 'resolve 的发现类型' },
            discoveries: { type: 'array', items: { type: 'object' }, description: '批量 resolve: [{id,text,kind}]' },
            result_tags: { type: 'array', items: { type: 'string' }, description: 'resolve 追加的结果标签' }
          },
          required: ['action']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'memory',
        description: '管理 AI 角色的局内记忆（绑定当前战役，不跨局）。action: list / add / update / delete / compact。只适用于 controller=ai 的角色；人类玩家和 DM 同伴不需要自动记忆。add 由 DM 写入客观观察、关系变化、承诺、线索或摘要；AI 玩家每次 `round` 宣言也可以自行提交记忆。只能写入该角色亲历或被玩家明确告知的事；不得把主线私聊、其他线过程或玩家未说出口的话写进 AI 记忆。compact 用 summary 把旧记忆归档为一条摘要，并保留最近 keep 条（默认 40）。memory_id 用于 update/delete。',
        parameters: {
          type: 'object',
          properties: {
            action: { type: 'string', enum: ['list', 'add', 'update', 'delete', 'compact'] },
            character_id: { type: 'string', description: 'AI 角色 id；list 省略时列出所有 AI 角色' },
            memory_id: { type: 'string', description: 'update/delete 的记忆 id' },
            kind: { type: 'string', enum: ['observation', 'relationship', 'promise', 'clue', 'goal', 'emotion', 'summary', 'intent'] },
            text: { type: 'string', description: '记忆内容；客观、简短、自包含' },
            importance: { type: 'integer', minimum: 1, maximum: 5 },
            confidence: { type: 'string', enum: ['certain', 'likely', 'rumor'], description: '确定/可能/传闻' },
            summary: { type: 'string', description: 'compact 时用于归档旧记忆的摘要，必须自包含' },
            keep: { type: 'integer', minimum: 1, maximum: 60, description: 'compact 时保留的最近记忆条数，默认 40' }
          },
          required: ['action']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'plan',
        description: '读取或修正 AI 玩家的当前计划（目标 + 下一步 + 风险/退路）。action: list / set / clear。计划按角色保存，只对 DM 和该 AI 可见，不进玩家 UI。AI 每次 `round` 宣言也可以自行提交 <plan_json>；DM 用这个工具纠错或推进。',
        parameters: {
          type: 'object',
          properties: {
            action: { type: 'string', enum: ['list', 'set', 'clear'] },
            character_id: { type: 'string', description: 'AI 角色 id' },
            goal: { type: 'string', description: '当前目标，1 句' },
            next: { type: 'string', description: '下一步打算做什么，1 句' },
            risks: { type: 'string', description: '主要风险 / 失败退路，可选' },
            status: { type: 'string', enum: ['active', 'done', 'blocked'], description: '计划状态' },
            thread_id: { type: 'string', description: '计划所属线；默认当前线' }
          },
          required: ['action']
        }
      }
    },
  ];
