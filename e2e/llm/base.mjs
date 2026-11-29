const SCRIPT = {
  title: '雪夜狐狸',
  visual_style: '冷色调电影感',
  characters: [{ id: 'c1', name: '小狐狸', description: '一只橙色的小狐狸，蓬松的尾巴' }],
  scenes: [{ id: 's1', name: '雪林', description: '夜晚落雪的松树林' }],
  props: [{ id: 'p1', name: '灯笼', description: '一盏红色纸灯笼' }],
  shots: [
    { duration_seconds: 5, plot_description: '小狐狸在雪林里抬头看灯笼', shot_size: '中景', camera_movement: '推', lighting: '月光', emotion: '好奇', dialogue: '', audio: '风声', characters: ['c1'], scenes: ['s1'], props: ['p1'], image_prompt: '中景，小狐狸在雪林里抬头', video_prompt: '小狐狸抬头，镜头缓慢推近' },
    { duration_seconds: 6, plot_description: '小狐狸叼起灯笼跑远', shot_size: '远景', camera_movement: '跟', lighting: '暖光', emotion: '开心', dialogue: '小狐狸：走吧！', audio: '脚步声', characters: ['c1'], scenes: ['s1'], props: ['p1'], image_prompt: '', video_prompt: '' },
  ],
}

const LONG = [
  { cut: true, image: '雪原上的小屋，清晨', prompt: '0-15 秒：镜头从远处推向小屋', duration: 15 },
  { cut: false, image: '', prompt: '0-15 秒：镜头穿过门进入屋内', duration: 15 },
]

export default [
  { name: 'storyboard', match: 'professional storyboard writer', reply: JSON.stringify(SCRIPT) },
  { name: 'compose', match: 'final prompts for AI image and video generation from storyboard rows', mapJson: { list: 'shots', wrap: 'shots', item: { id: '$id', image_prompt: 'image: $plot', video_prompt: 'video: $plot' } } },
  { name: 'long video', match: 'planning one long video', reply: JSON.stringify(LONG) },
  { name: 'batch optimize', match: 'Rewrite every prompt in the JSON list', mapJson: { item: { id: '$id', prompt: 'optimized: $prompt' } } },
  { name: 'ocr', match: 'precise OCR engine', reply: 'OPEN\nSALE 50%' },
  { name: 'translate', match: 'You translate prompts', reply: 'a fox walking through deep snow at night' },
  { name: 'optimize', match: 'You rewrite prompts for AI image and video generation', reply: 'a small red fox in deep snow, moonlight, shallow depth of field, cinematic' },
  { name: 'speech line', match: 'directions for a voice actor', reply: '好的，老板，我马上做。' },
  { name: 'subject name', match: 'bright, highlighted subject', reply: '杯子' },
  { name: 'audio split', match: 'You cut audio files', reply: '{"segments": [[0, 2], [2, 4.5]]}' },
]
