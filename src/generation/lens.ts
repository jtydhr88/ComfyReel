export interface Stack { genre?: string; rhythm?: string; lighting?: string; palette?: string; styling?: string }

export interface Lens extends Stack { camera: string; lens: string; focal: number; aperture: number; on: boolean }

export const LENS_OPTIONS = {
  camera: ['Arri Alexa 35', 'Arri Alexa Mini LF', 'Panavision DXL2', 'RED V-Raptor', 'Sony Venice 2', 'Arriflex 416 16mm', 'Hasselblad X2D'],
  lens: ['Arri Signature Prime', 'Cooke S4/i', 'Zeiss Supreme Prime', 'Panavision C-Series Anamorphic', 'Leica Summilux-C', 'Canon K35'],
  focal: [14, 24, 35, 50, 75, 85, 125],
  aperture: [1.4, 2, 2.8, 4, 5.6, 8, 11],
}

export const DEFAULT_LENS: Lens = { camera: 'Panavision DXL2', lens: 'Arri Signature Prime', focal: 35, aperture: 4, on: false }

export const STACK: Record<keyof Stack, Record<string, string>> = {
  genre: {
    'wes-anderson': 'Wes Anderson style: perfectly symmetrical centered framing, flat staging, whimsical storybook mood',
    'film-noir': 'film noir: hard chiaroscuro shadows, smoky atmosphere, fatalistic mood',
    documentary: 'documentary realism: observational, natural unposed moments, available light',
    'coming-of-age': 'coming-of-age drama: tender nostalgic mood, warm intimate moments',
  },
  rhythm: {
    dynamic: 'dynamic energy with motion and diagonal composition',
    calm: 'calm, still and contemplative composition',
    progressive: 'building tension that leads the eye deeper into the frame',
    rhythmic: 'rhythmic repeating shapes and patterns',
  },
  lighting: {
    'overcast-exterior': 'soft diffused overcast exterior daylight',
    'golden-hour': 'warm low golden hour sunlight with long shadows',
    'subway-fluorescent': 'flickering green-tinted subway fluorescent light',
    'interrogation-room': 'a single harsh overhead lamp in a dark interrogation room',
    'car-interior-night': 'car interior at night lit by passing street lights and dashboard glow',
    'blue-hour': 'cool blue hour twilight',
    'rain-reflections': 'wet streets with neon reflections in the rain',
    'night-exterior': 'moody night exterior with practical street lamps',
  },
  palette: {
    'primary-color-musical': 'bold primary colors of a classic movie musical',
    'teal-orange': 'teal and orange color grade',
    'desaturated-noir': 'desaturated, near-monochrome noir palette',
    'pastel-daylight': 'soft pastel daylight palette',
    'neon-night': 'saturated magenta and cyan neon night palette',
    'earth-tone': 'earthy browns, ochres and olive tones',
    monochrome: 'black and white monochrome',
    'golden-warm': 'warm golden amber palette',
  },
  styling: {
    '30s-hollywood': '1930s Hollywood glamour wardrobe and set dressing',
    'contemporary-street': 'contemporary streetwear styling',
    'retro-futurism': 'retro-futuristic wardrobe and production design',
    'period-drama': 'period drama costumes and props',
    'minimal-editorial': 'minimalist editorial fashion styling',
  },
}

export interface FilmLook { id: string; name?: string; stack: Stack }

export const FILM_LOOKS: FilmLook[] = [
  { id: 'musical', stack: { palette: 'primary-color-musical', styling: '30s-hollywood', lighting: 'golden-hour' } },
  { id: 'dynamic', stack: { genre: 'wes-anderson', rhythm: 'dynamic' } },
]

export const stackOf = (lens: Lens): Stack => ({ genre: lens.genre, rhythm: lens.rhythm, lighting: lens.lighting, palette: lens.palette, styling: lens.styling })

export function lensPrompt(lens: Lens): string {
  const { camera, lens: glass, focal, aperture } = lens
  const stack = (Object.keys(STACK) as (keyof Stack)[]).flatMap((k) => (lens[k] ? [STACK[k][lens[k]!]] : []))
  return [`Shot on ${camera} with ${glass} lens, ${focal}mm focal length, f/${aperture}.`, stack.length ? `Look: ${stack.join('; ')}.` : ''].filter(Boolean).join(' ')
}
