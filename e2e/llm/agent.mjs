const LONG = Array.from({ length: 80 }, (_, i) => `第 ${i + 1} 行：雪越下越大。`).join('\n\n')

const chat = [
  { name: 'agt hello', match: 'AGT问候', afterTool: false, reply: '你好，我是**测试导演**。\n\n- 先看画布\n- 再动手' },
  { name: 'agt add done', match: 'AGT加节点', afterTool: true, scope: 'user', reply: '文本节点已经放好了。' },
  { name: 'agt add', match: 'AGT加节点', afterTool: false, tools: [{ name: 'add_node', arguments: { kind: 'text', name: 'AGT文本', text: '雪夜里的小狐狸' } }] },
  { name: 'agt two done', match: 'AGT两步', afterTool: true, scope: 'user', reply: 'AGT两步完成' },
  { name: 'agt two', match: 'AGT两步', afterTool: false, tools: [{ name: 'get_canvas' }, { name: 'list_models' }] },
  { name: 'agt bad done', match: 'AGT坏节点', afterTool: true, scope: 'user', reply: '那个节点不存在。' },
  { name: 'agt bad', match: 'AGT坏节点', afterTool: false, tools: [{ name: 'update_node', arguments: { id: 't-agtmissing', name: 'x' } }] },
  { name: 'agt talk', match: 'AGT空话', afterTool: false, reply: 'I called add_node and put the lantern on the canvas.' },
  { name: 'agt long', match: 'AGT长文', afterTool: false, reply: LONG },
  { name: 'agt run declined', match: 'AGT生成[\\s\\S]*"declined"', scope: 'all', afterTool: true, reply: '好的，这次不生成。' },
  { name: 'agt run done', match: '〔AGT生成·2〕', scope: 'all', afterTool: true, reply: '图片生成完毕。' },
  { name: 'agt run wait', match: 'AGT生成', scope: 'user', afterTool: true, reply: '〔AGT生成·2〕等结果', tools: [{ name: 'wait_nodes', arguments: { ids: ['i-agtrun'], timeout_s: 30 } }] },
  { name: 'agt run', match: 'AGT生成', afterTool: false, reply: '先开始生成。', tools: [{ name: 'run_nodes', arguments: { ids: ['i-agtrun'] } }] },
  { name: 'agt hold done', match: 'AGT等一下', afterTool: true, scope: 'user', reply: '收到回复。' },
  { name: 'agt hold', match: 'AGT等一下', afterTool: false, tools: [{ name: 'ask_user', arguments: { prompt: 'AGT先等等', options: [{ id: 'a', label: '继续' }, { id: 'b', label: '换个方向' }] } }] },
  { name: 'agt queued', match: 'AGT排队', afterTool: false, reply: '排队的消息收到了。' },
]

const PLAN = { title: 'AGT短片计划', steps: [{ title: '写剧本', detail: '三段式', status: 'done' }, { title: '生成镜头', status: 'running' }, { title: '剪辑成片' }] }

const ask = (phrase, args, answers) => [
  ...answers.map(([pattern, reply]) => ({ name: `${phrase} answered`, match: `${phrase}[\\s\\S]*${pattern}`, scope: 'all', afterTool: true, reply })),
  { name: `${phrase} ask`, match: phrase, afterTool: false, tools: [{ name: 'ask_user', arguments: args }] },
]

const cards = [
  { name: 'agt plan done', match: 'AGT看计划', afterTool: true, scope: 'user', reply: '计划已列出。' },
  { name: 'agt plan', match: 'AGT看计划', afterTool: false, tools: [{ name: 'plan', arguments: PLAN }] },
  { name: 'agt plan approved', match: 'AGT定计划[\\s\\S]*"approved"', scope: 'all', afterTool: true, reply: '开始执行计划。' },
  { name: 'agt plan revise', match: 'AGT定计划[\\s\\S]*"revise"[\\s\\S]*多一个镜头', scope: 'all', afterTool: true, reply: '按你的意见再加一个镜头。' },
  { name: 'agt plan confirm', match: 'AGT定计划', afterTool: false, tools: [{ name: 'plan', arguments: { ...PLAN, confirm: true } }] },
  ...ask('AGT单选', { prompt: '想要什么画风？', options: [{ id: 'ink', label: '水墨', description: '黑白水墨' }, { id: 'cyber', label: '赛博' }, { id: 'clay', label: '黏土' }] }, [
    ['"selected": \\["cyber"\\]', '你选了赛博。'],
  ]),
  ...ask('AGT多选', { prompt: '加哪些元素？', options: [{ id: 'snow', label: '雪' }, { id: 'lamp', label: '灯笼' }, { id: 'fox', label: '狐狸' }], max_selections: 2, allow_other: true }, [
    ['"selected": \\["snow", "fox"\\][\\s\\S]*"other_text": "月亮"', '雪、狐狸，还有月亮。'],
  ]),
  ...ask('AGT填空', { prompt: '主角叫什么？', allow_other: true }, [['"other_text": "阿雪"', '主角就叫阿雪。']]),
  ...ask('AGT表单', {
    prompt: '开拍前确认几件事',
    questions: [
      { id: 'look', prompt: '画风？', options: [{ id: 'ink', label: '水墨' }, { id: 'film', label: '胶片' }], required: true },
      { id: 'len', prompt: '时长？', options: [{ id: 's15', label: '15 秒' }, { id: 's30', label: '30 秒' }] },
      { id: 'note', prompt: '还有补充吗？', allow_other: true },
    ],
  }, [['"look": \\{"selected": \\["film"\\][\\s\\S]*"len": \\{"selected": \\["s30"\\][\\s\\S]*"other_text": "要下雪"', '胶片、30 秒、要下雪，收到。']]),
  { name: 'agt handoff done', match: 'AGT转交', afterTool: true, scope: 'user', reply: '这个需求更适合编剧模式。' },
  { name: 'agt handoff', match: 'AGT转交', afterTool: false, tools: [{ name: 'handoff', arguments: { mode: 'original', request: 'AGT写三集短剧剧本', reason: 'AGT这是写剧本的需求' } }] },
  { name: 'agt handoff target', match: 'AGT写三集短剧剧本', afterTool: false, reply: '剧本大纲写好了。' },
  { name: 'agt files done', match: '〔AGT文件·2〕', scope: 'all', afterTool: true, reply: '笔记写好也读过了。' },
  { name: 'agt files read', match: 'AGT写笔记', scope: 'user', afterTool: true, reply: '〔AGT文件·2〕', tools: [{ name: 'read_file', arguments: { path: 'notes/agt.md' } }] },
  { name: 'agt files', match: 'AGT写笔记', afterTool: false, tools: [{ name: 'write_file', arguments: { path: 'notes/agt.md', text: '# 大纲\n第一行：雪夜\n第二行：灯笼' } }] },
  { name: 'agt sub one', match: 'AGT子任务一', afterTool: false, reply: '角色图画好了。' },
  { name: 'agt sub two', match: 'AGT子任务二', afterTool: false, reply: '场景图画好了。' },
  { name: 'agt subagents done', match: 'AGT分工', afterTool: true, scope: 'user', reply: '两个子 Agent 都完成了。' },
  { name: 'agt subagents', match: 'AGT分工', afterTool: false, tools: [{ name: 'run_subagents', arguments: { agents: [{ name: '角色组', task: 'AGT子任务一：画角色' }, { task: 'AGT子任务二：画场景' }] } }] },
  { name: 'agt compact', match: '^Compress our conversation so far', afterTool: false, reply: 'AGT摘要：用户在做雪夜短片。' },
  { name: 'agt tidy done', match: 'AGT整理', afterTool: true, scope: 'user', reply: '整理好了。' },
  {
    name: 'agt tidy',
    match: 'AGT整理',
    afterTool: false,
    tools: [
      { name: 'update_node', arguments: { id: 't-agta', name: 'AGT甲改' } },
      { name: 'connect', arguments: { links: [{ source: 't-agta', target: 't-agtb' }] } },
      { name: 'group_nodes', arguments: { ids: ['t-agta', 't-agtb'], name: 'AGT组' } },
      { name: 'focus', arguments: { ids: ['t-agtb'] } },
    ],
  },
]

const draft = (name, extra = '') => [
  '好的，这是草稿：',
  '',
  '~~~skill',
  '---',
  `name: ${name}`,
  'description: 雪夜短片技能',
  'use_scenario: 拍一条雪夜短片',
  'how_to_use: 给一个主题',
  'output: 一条短片',
  'type: video',
  extra,
  '---',
  '',
  '# 雪夜短片',
  '先写剧本，再出图。',
  '',
  '=== refs/look.md ===',
  '冷色调，月光。',
  '~~~',
  '',
  '保存后就能用。',
].filter((line) => line !== null).join('\n')

const skills = [
  { name: 'agt skill optimize', match: '^You improve Skill playbooks', afterTool: false, reply: '```markdown\n# AGT优化后\n\n1. 先看画布\n2. 再生成\n```' },
  { name: 'agt skill update', match: '\\[Skill "Skill creator"[\\s\\S]*\\[Skill to update: agtupdate ', afterTool: false, reply: draft('agtupdate 新版', 'updates: agtupdate') },
  { name: 'agt skill nodes', match: '\\[Skill "Skill creator"[\\s\\S]*Referenced nodes', afterTool: false, reply: draft('agtdraft 节点') },
  { name: 'agt skill draft', match: '\\[Skill "Skill creator"', afterTool: false, reply: draft('agtdraft 雪夜') },
]

export default [...chat, ...cards, ...skills]
