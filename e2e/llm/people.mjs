const PROFILE = {
  display_name: '林夏',
  gender: 'female',
  age_stage: 'young',
  region: 'eastAsia',
  era: 'present',
  build: 'slim',
  hair_color: 'black',
  generation_prompt: 'A young East Asian woman with shoulder-length black hair, light denim jacket, white sneakers, calm expression, realistic film still style.',
}

export default [
  { name: 'character profile', match: 'film character studio and reply with one JSON object', reply: JSON.stringify(PROFILE) },
]
