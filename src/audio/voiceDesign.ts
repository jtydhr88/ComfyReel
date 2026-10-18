import { queuePrompt, waitForFiles } from '../platform/comfy/queue'
import { lang } from '../platform/i18n'
import { designGraph } from './speech'

export const LANGUAGES = ['Chinese', 'English', 'Japanese', 'Korean', 'German', 'French', 'Russian', 'Portuguese', 'Spanish', 'Italian']
export const ACCENTS: Record<string, string[]> = {
  Chinese: ['Mandarin', 'Beijing', 'Taiwanese', 'Cantonese', 'Sichuan', 'Northeastern'],
  English: ['American', 'British', 'Australian', 'Indian', 'Irish', 'Scottish'],
  Spanish: ['Castilian', 'Mexican', 'Argentine'],
  Portuguese: ['Brazilian', 'European'],
  French: ['Parisian', 'Canadian'],
}
export const GENDERS = ['female', 'male']
export const AGES = ['child', 'teen', 'young', 'adult', 'middle', 'senior']
export const LANG_CODES: Record<string, string> = { Chinese: 'zh', English: 'en', Japanese: 'ja', Korean: 'ko' }

const AGE_WORDS: Record<string, string> = { child: 'young child', teen: 'teenage', young: 'young adult', adult: 'adult', middle: 'middle-aged', senior: 'elderly' }

const LINES: Record<string, string> = {
  Chinese: '你好，很高兴认识你。今天的阳光真好，我们一起出去走走吧。',
  English: 'Hello, it is so nice to meet you. The sun is out today, so let us go for a walk together.',
  Japanese: 'こんにちは、はじめまして。今日はいい天気ですね、一緒に散歩に行きましょう。',
  Korean: '안녕하세요, 만나서 반가워요. 오늘 날씨가 정말 좋네요, 같이 산책하러 가요.',
  German: 'Hallo, schön dich kennenzulernen. Heute scheint die Sonne, lass uns zusammen spazieren gehen.',
  French: "Bonjour, ravi de te rencontrer. Il fait beau aujourd'hui, allons nous promener ensemble.",
  Russian: 'Привет, рад познакомиться. Сегодня солнечно, давай прогуляемся вместе.',
  Portuguese: 'Olá, muito prazer em te conhecer. Hoje está um dia lindo, vamos dar um passeio juntos.',
  Spanish: 'Hola, encantado de conocerte. Hoy hace sol, vamos a dar un paseo juntos.',
  Italian: "Ciao, piacere di conoscerti. Oggi c'è il sole, andiamo a fare una passeggiata insieme.",
}

export interface VoiceSpec { language: string; accent: string; gender: string; age: string; description: string }

export const blankSpec = (): VoiceSpec => ({ language: lang === 'zh' ? 'Chinese' : 'English', accent: '', gender: '', age: 'adult', description: '' })

export const textLanguage = (text: string) => (/[぀-ヿ]/.test(text) ? 'Japanese' : /[가-힯]/.test(text) ? 'Korean' : /[㐀-鿿]/.test(text) ? 'Chinese' : blankSpec().language)

export const specReady = (s: VoiceSpec) => !!(s.language && s.gender && s.age)

export function describeVoice(s: VoiceSpec): string {
  const who = `A ${AGE_WORDS[s.age]} ${s.gender} voice${s.accent ? ` with a ${s.accent} accent` : ''}.`
  return [who, s.description.trim()].filter(Boolean).join(' ')
}

export async function designVoices(description: string, language: string, count: number): Promise<string[]> {
  const seeds = Array.from({ length: count }, () => Math.floor(Math.random() * 2 ** 31))
  const id = await queuePrompt(designGraph(description, LINES[language], seeds))
  const files = await Promise.all(seeds.map((_, i) => waitForFiles(id, `s${i}`)))
  return files.map(([src]) => src)
}
