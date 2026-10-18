export type StyleKind = 'hair' | 'makeup' | 'outfit'
export type Gender = 'female' | 'male'

export interface StyleItem { kind: StyleKind; category: string; gender: Gender; key: string; prompt: string }

type Row = [string, string]

const group = (kind: StyleKind, category: string, gender: Gender, rows: Row[]): StyleItem[] => rows.map(([key, prompt]) => ({ kind, category, gender, key, prompt }))

export const CATALOG: StyleItem[] = [
  ...group('hair', 'modern', 'female', [
    ['LongStraight', 'long sleek straight hair falling past the shoulders'],
    ['BigWaves', 'long hair styled in big glossy waves'],
    ['BobCut', 'a chin-length bob cut'],
    ['ShoulderLength', 'shoulder-length medium hair with soft ends'],
    ['HighPonytail', 'a high ponytail tied at the crown'],
    ['LowPonytail', 'a low ponytail at the nape of the neck'],
    ['TwinTails', 'twin tails tied on both sides of the head'],
    ['Bun', 'a neat round bun on top of the head'],
    ['HalfUp', 'a half-up half-down hairstyle'],
    ['Braids', 'long braided hair'],
    ['AirBangs', 'light wispy see-through bangs'],
    ['BluntBangs', 'thick straight-cut blunt bangs'],
  ]),
  ...group('hair', 'ancient', 'female', [
    ['HangingHair', 'long loose hair hanging down the back in classical Chinese style'],
    ['HighBun', 'a tall classical Chinese high bun with hairpins'],
    ['DoubleLoopBun', 'a classical double-loop bun on top of the head'],
    ['FlyingFairyBun', 'an elegant upswept flying fairy bun from Tang dynasty paintings'],
    ['SnakeBun', 'a twisted coiling snake-shaped classical bun'],
    ['TaoistBun', 'a simple Taoist priestess topknot with a wooden pin'],
    ['HalfTied', 'classical half-tied long hair with a ribbon'],
    ['FlowerCrown', 'a classical updo crowned with flowers'],
    ['FallingHorseBun', 'a side-slanted falling horse bun of the Han dynasty'],
    ['PrincessBraids', 'classical princess braids decorated with beads'],
    ['CordBraids', 'long hair braided with colored cords'],
  ]),
  ...group('hair', 'republic', 'female', [
    ['FingerWaves', 'glossy 1920s finger waves'],
    ['QipaoCurls', 'short vintage curls of 1930s Shanghai'],
    ['StudentBob', 'an ear-length 1920s schoolgirl bob'],
  ]),
  ...group('hair', 'xianxia', 'female', [
    ['ExtraLongFlowingHair', 'extremely long flowing hair drifting in the air'],
    ['RibbonTiedHair', 'long hair tied with a flowing silk ribbon'],
    ['Dreadlocks', 'wild fantasy dreadlocks'],
    ['EtherealHighUpdo', 'an ethereal towering updo with jade ornaments'],
    ['CordBraids', 'long hair braided with colored cords'],
  ]),
  ...group('hair', 'scifi', 'female', [
    ['SleekShortHair', 'a sleek sharp short haircut'],
    ['GeometricCut', 'an asymmetric geometric haircut'],
    ['SingleSideHighlight', 'hair with a bright dyed streak on one side'],
    ['MechanicalAccessoryHair', 'futuristic hair with metallic mechanical clips'],
    ['TwoToneGradient', 'two-tone gradient dyed hair'],
  ]),
  ...group('hair', 'ethnic', 'female', [
    ['EthnicBraids', 'traditional ethnic braids with beads'],
    ['IntegratedHeaddressHair', 'hair styled together with a traditional ethnic headdress'],
  ]),
  ...group('hair', 'children', 'female', [
    ['ChildrensBob', 'a round childish bowl bob'],
    ['SmallBraids', 'two small pigtail braids'],
  ]),
  ...group('hair', 'modern', 'male', [
    ['BuzzCut', 'a very short buzz cut'],
    ['SlickedBack', 'hair slicked straight back'],
    ['Pompadour', 'a glossy pompadour with a side part'],
    ['ShortTexturedHair', 'short messy textured hair'],
    ['MiddlePart', 'medium hair with a center part'],
    ['Curls', 'short curly hair'],
  ]),
  ...group('hair', 'ancient', 'male', [
    ['ScholarTopknot', 'a classical scholar topknot with a cloth band'],
    ['GeneralCrownTopknot', "a general's tall topknot held by a metal crown"],
    ['MaleTaoistBun', 'a Taoist topknot with a wooden hairpin'],
    ['YoungManLooseBun', "a young swordsman's loose half bun"],
    ['LooseHair', 'long loose untied hair'],
  ]),
  ...group('hair', 'republic', 'male', [['OiledSlickBack', 'oiled glossy slicked-back 1930s hair']]),
  ...group('hair', 'ethnic', 'male', [
    ['EthnicBraids', 'traditional ethnic braids with beads'],
    ['IntegratedHeaddressHair', 'hair styled together with a traditional ethnic headdress'],
  ]),
  ...group('hair', 'xianxia', 'male', [
    ['RibbonTiedHair', 'long hair tied with a flowing silk ribbon'],
    ['Dreadlocks', 'wild fantasy dreadlocks'],
  ]),
  ...group('hair', 'scifi', 'male', [
    ['SleekShortHair', 'a sleek sharp short haircut'],
    ['GeometricCut', 'an asymmetric geometric haircut'],
    ['SingleSideHighlight', 'hair with a bright dyed streak on one side'],
    ['MechanicalAccessoryHair', 'futuristic hair with metallic mechanical clips'],
    ['TwoToneGradient', 'two-tone gradient dyed hair'],
  ]),
  ...group('hair', 'children', 'male', [
    ['ChildrensBob', 'a round childish bowl cut'],
    ['BoysBuzzCut', "a boy's short buzz cut"],
  ]),
  ...group('makeup', 'period', 'female', [
    ['WeiJinPlumBlossomMakeup', 'Wei-Jin plum blossom makeup with a small red flower painted on the forehead'],
    ['QinHanRedMakeup', 'Qin-Han red makeup with rosy cheeks and red lips'],
    ['QinHanWhiteMakeup', 'Qin-Han white makeup with a pale powdered face'],
    ['WeiJinForeheadYellowMakeup', 'Wei-Jin makeup with yellow powder on the forehead'],
    ['WeiJinDawnGlowMakeup', 'Wei-Jin dawn glow makeup with red blush near the temples'],
    ['TangThreeWhiteMakeup', 'Tang dynasty three-white makeup highlighting forehead, nose and chin'],
    ['TangPeachBlossomMakeup', 'Tang dynasty peach blossom makeup with pink cheeks'],
    ['TangHuadianMakeup', 'Tang dynasty makeup with an ornamental huadian mark between the brows'],
    ['TangFlyingCloudMakeup', 'Tang dynasty flying cloud makeup with rouge sweeping to the eyes'],
    ['TangWineFlushMakeup', 'Tang dynasty wine flush makeup with deep red cheeks'],
    ['SongPearlHuadianMakeup', 'Song dynasty makeup with pearl ornaments on the face'],
    ['MingNaturalMakeup', 'plain elegant Ming dynasty makeup'],
    ['QingBannerMakeup', 'Qing dynasty Manchu court makeup'],
  ]),
  ...group('makeup', 'modern', 'female', [
    ['BareFace', 'a clean bare face without makeup'],
    ['NudeMakeup', 'subtle nude makeup'],
    ['PeachBlossomLook', 'soft peach-pink blush makeup'],
    ['DailyLightMakeup', 'light everyday makeup'],
    ['CoolGlamMakeup', 'cool glamorous makeup with sharp liner'],
    ['SweetMakeup', 'sweet pink makeup with glossy lips'],
    ['KoreanMakeup', 'Korean-style dewy makeup with gradient lips'],
  ]),
  ...group('makeup', 'western', 'female', [
    ['ContouredMakeup', 'sculpted contour makeup'],
    ['RetroRedLipMakeup', 'retro makeup with classic red lips and winged liner'],
    ['SmokyMakeup', 'dark smoky eye makeup'],
    ['MixedRaceMakeup', 'deep-set eye makeup that gives a mixed-heritage look'],
    ['MetallicIridescentMakeup', 'metallic iridescent eyeshadow makeup'],
  ]),
  ...group('makeup', 'guochao', 'female', [
    ['GuochaoMakeup', 'modern Chinese guochao makeup with red accents'],
    ['StageMakeup', 'heavy dramatic stage makeup'],
    ['OperaDanMakeup', 'Peking opera dan role makeup with pink eye area'],
    ['OperaShengMakeup', 'Peking opera sheng role makeup'],
  ]),
  ...group('makeup', 'effects', 'female', [
    ['SicklyMakeupLook', 'sickly makeup with pale skin and dark circles'],
    ['GhostMakeup', 'ghostly corpse makeup with grey skin'],
    ['ZombieMakeup', 'zombie special effects makeup with rotting skin'],
    ['AgingMakeup', 'aging makeup adding wrinkles and age spots'],
    ['WoundMakeup', 'wound makeup with cuts and bruises'],
  ]),
  ...group('makeup', 'republic', 'female', [['RepublicMakeup', '1930s Shanghai makeup with thin arched brows and dark red lips']]),
  ...group('makeup', 'children', 'female', [['ChildNoMakeup', 'a natural child face without makeup']]),
  ...group('makeup', 'modern', 'male', [
    ['MensRetouch', 'clean groomed male skin retouching'],
    ['NudeMakeup', 'subtle natural grooming makeup'],
    ['BareFace', 'a clean bare face without makeup'],
    ['KoreanMakeup', 'Korean-style clean male makeup'],
  ]),
  ...group('makeup', 'western', 'male', [
    ['ContouredMakeup', 'sculpted contour makeup'],
    ['MixedRaceLookMakeup', 'deep-set eye makeup that gives a mixed-heritage look'],
    ['SmokyMakeup', 'dark smoky eye makeup'],
  ]),
  ...group('makeup', 'effects', 'male', [
    ['WoundMakeup', 'wound makeup with cuts and bruises'],
    ['AgingMakeup', 'aging makeup adding wrinkles and age spots'],
    ['GhostMakeup', 'ghostly corpse makeup with grey skin'],
    ['ZombieMakeup', 'zombie special effects makeup with rotting skin'],
    ['SickMakeup', 'sickly makeup with pale skin and dark circles'],
  ]),
  ...group('makeup', 'guochao', 'male', [
    ['OperaDanMakeup', 'Peking opera dan role makeup with pink eye area'],
    ['OperaShengMakeup', 'Peking opera sheng role makeup'],
  ]),
  ...group('makeup', 'children', 'male', [['ChildNoMakeup', 'a natural child face without makeup']]),
  ...group('outfit', 'modern', 'female', [
    ['CasualWear1', 'a casual knit sweater and jeans'],
    ['CasualWear2', 'a loose T-shirt with a denim jacket and wide pants'],
    ['CasualWear3', 'a cozy cardigan over a plain top and a pleated skirt'],
    ['Dress1', 'a floral printed midi dress'],
    ['Dress2', 'a simple white summer dress'],
    ['Dress3', 'a fitted black knee-length dress'],
    ['Dress4', 'a flowing chiffon maxi dress'],
    ['BusinessSuit1', "a tailored women's business suit with a blazer and trousers"],
    ['BusinessSuit2', 'a fitted blazer with a pencil skirt'],
    ['CommuteWear', 'smart commuting wear with a trench coat'],
    ['Sportswear1', 'a sports bra and leggings'],
    ['Sportswear2', 'a zip-up track jacket and jogger pants'],
    ['Sportswear3', 'a tennis outfit with a pleated skirt'],
    ['Sportswear4', 'a hoodie with running shorts'],
    ['JkUniform1', 'a Japanese school uniform with a sailor collar and pleated skirt'],
    ['JkUniform2', 'a Japanese school blazer uniform with a plaid skirt'],
    ['SchoolUniform1', 'a Chinese school tracksuit uniform'],
    ['SchoolUniform2', 'a school shirt with a tie and skirt'],
    ['SchoolUniform3', 'a school sweater vest uniform'],
    ['Streetwear1', 'oversized streetwear with a hoodie and cargo pants'],
    ['Streetwear2', 'a cropped jacket with baggy jeans and sneakers'],
    ['Homewear1', 'soft cotton pajamas'],
    ['Homewear2', 'a fluffy loungewear set'],
    ['Homewear3', 'a silk robe over sleepwear'],
  ]),
  ...group('outfit', 'modern', 'male', [
    ['CasualWear1', 'a casual crew-neck sweater and jeans'],
    ['CasualWear2', 'a plain T-shirt with an open shirt and chinos'],
    ['Suit1', 'a dark tailored two-piece suit with a tie'],
    ['Suit2', 'a light grey suit without a tie'],
    ['Suit3', 'a three-piece suit with a waistcoat'],
    ['Leisurewear1', 'a polo shirt with shorts'],
    ['Leisurewear2', 'a linen shirt with loose trousers'],
    ['Sportswear1', 'a zip-up track jacket and jogger pants'],
    ['Sportswear2', 'a basketball jersey and shorts'],
    ['SchoolUniform1', 'a Chinese school tracksuit uniform'],
    ['SchoolUniform2', 'a school blazer uniform with a tie'],
    ['Jacket1', 'a leather biker jacket'],
    ['Jacket2', 'a bomber jacket'],
  ]),
  ...group('outfit', 'ancient', 'female', [
    ['ChestHighRuqun', 'a Tang-style hanfu with the skirt tied high above the chest'],
    ['CrossCollarRuqun', 'a cross-collar hanfu top with a long skirt'],
    ['QujuRobe', 'a Han dynasty curved-hem quju robe'],
    ['WaistHighRuqun', 'a hanfu with the skirt tied at the waist'],
    ['WideSleeveRobe', 'a wide-sleeve outer robe over hanfu'],
    ['PalaceDress', 'an ornate imperial palace gown'],
    ['BattleArmor', "an ancient Chinese woman warrior's armor"],
    ['TaoistRobe', 'a plain Taoist robe'],
  ]),
  ...group('outfit', 'ancient', 'male', [
    ['RoundCollarRobe', 'a round-collar official robe with a belt'],
    ['ZhijuRobe', 'a Han dynasty straight-hem robe'],
    ['OfficialRobe', 'an imperial court official uniform with a hat'],
    ['Armor', "an ancient Chinese general's armor"],
    ['TaoistRobe', 'a plain Taoist robe'],
    ['ScholarGown', "a scholar's long gown"],
    ['MartialAttire', "a fitted martial artist's outfit with arm guards"],
  ]),
  ...group('outfit', 'xianxia', 'female', [
    ['ImmortalRobe', 'flowing layered white immortal robes'],
    ['FantasyTribalAttire', 'exotic fantasy tribal attire with ornaments'],
    ['FeatherRobe', 'a delicate feathered fairy robe'],
    ['MageRobe', 'an embroidered mage robe'],
    ['BattleRobe', 'a fantasy battle robe with metal guards'],
  ]),
  ...group('outfit', 'xianxia', 'male', [
    ['ImmortalRobe', 'flowing layered white immortal robes'],
    ['FantasyTribalAttire', 'exotic fantasy tribal attire with ornaments'],
    ['MageRobe', 'an embroidered mage robe'],
    ['BattleRobe', 'a fantasy battle robe with metal guards'],
  ]),
  ...group('outfit', 'republic', 'female', [
    ['Qipao1', 'a classic fitted silk qipao'],
    ['Qipao2', 'a long embroidered qipao'],
    ['Qipao3', 'a short-sleeve printed cotton qipao'],
    ['ModernizedQipao1', 'a modernized short qipao dress'],
    ['ModernizedQipao2', 'a modern qipao-inspired evening dress'],
    ['StudentUniform', "a 1920s schoolgirl's blue blouse and black skirt"],
    ['WesternFormalwear1', 'a 1930s western-style evening gown'],
    ['WesternFormalwear2', 'a 1930s fur-trimmed coat over a dress'],
    ['WesternFormalwear3', 'a 1930s beaded flapper dress'],
    ['MilitaryUniform', 'a 1930s military uniform'],
  ]),
  ...group('outfit', 'republic', 'male', [
    ['Changshan1', 'a traditional Chinese long gown'],
    ['Changshan2', 'a long gown with a short mandarin jacket over it'],
    ['WesternFormalwear1', 'a 1930s three-piece suit with a fedora'],
    ['WesternFormalwear2', 'a 1930s double-breasted suit'],
    ['WesternFormalwear3', 'a 1930s tuxedo'],
    ['MilitaryUniform1', 'a 1930s officer uniform'],
    ['MilitaryUniform2', 'a 1930s soldier uniform'],
  ]),
  ...group('outfit', 'scifi', 'female', [
    ['Techwear1', 'black techwear with straps and pockets'],
    ['Techwear2', 'a hooded techwear jacket with utility pants'],
    ['Uniform1', 'a sleek starship crew uniform'],
    ['Uniform2', 'a futuristic security uniform'],
    ['BattleArmor1', 'a sleek white sci-fi armor suit'],
    ['BattleArmor2', 'a heavy mechanical combat armor'],
    ['BattleArmor3', 'a glowing power armor'],
    ['BattleArmor4', 'a stealth bodysuit with armor plates'],
    ['CyberJacket', 'a neon-trimmed cyberpunk jacket'],
  ]),
  ...group('outfit', 'scifi', 'male', [
    ['Techwear1', 'black techwear with straps and pockets'],
    ['Techwear2', 'a hooded techwear jacket with utility pants'],
    ['Uniform1', 'a sleek starship crew uniform'],
    ['Uniform2', 'a futuristic security uniform'],
    ['BattleArmor1', 'a sleek white sci-fi armor suit'],
    ['BattleArmor2', 'a heavy mechanical combat armor'],
    ['BattleArmor3', 'a glowing power armor'],
    ['BattleArmor4', 'a stealth bodysuit with armor plates'],
    ['CyberJacket1', 'a neon-trimmed cyberpunk jacket'],
    ['CyberJacket2', 'a cyberpunk leather coat with LED lines'],
  ]),
  ...group('outfit', 'formal', 'female', [
    ['WeddingDress1', 'a white ball-gown wedding dress'],
    ['WeddingDress2', 'a slim lace wedding dress'],
    ['EveningGown1', 'a long satin evening gown'],
    ['EveningGown2', 'a sparkling sequin evening gown'],
  ]),
  ...group('outfit', 'formal', 'male', [
    ['Tailcoat1', 'a black tailcoat with a white bow tie'],
    ['Tailcoat2', 'a navy tailcoat'],
    ['Tailcoat3', 'a white dinner jacket tuxedo'],
  ]),
  ...(['female', 'male'] as const).flatMap((g) => group('outfit', 'ethnic', g, [
    ['BohemianNomad', 'a bohemian nomad outfit with fringes and layers'],
    ['MiaoAttire', 'traditional Miao attire with silver ornaments'],
    ['TibetanAttire', 'a traditional Tibetan robe'],
    ['MongolianAttire', 'a traditional Mongolian deel robe'],
  ])),
]

export const CATEGORIES: Record<StyleKind, string[]> = {
  hair: ['modern', 'ancient', 'republic', 'xianxia', 'scifi', 'ethnic', 'children'],
  makeup: ['modern', 'period', 'republic', 'western', 'guochao', 'effects', 'children'],
  outfit: ['modern', 'ancient', 'xianxia', 'republic', 'scifi', 'formal', 'ethnic'],
}

export const HAIR_COLORS: Row[] = [
  ['#0b0b0b', 'jet black'], ['#23170b', 'dark brown'], ['#5c3518', 'chestnut brown'], ['#80512d', 'caramel brown'], ['#ac7650', 'light brown'],
  ['#d2a27d', 'honey blonde'], ['#6c5a4e', 'ash brown'], ['#818181', 'silver grey'], ['#d8d0c4', 'platinum'], ['#f0e2c8', 'pale blonde'],
]

export const LIP_COLORS: Row[] = [
  ['#662630', 'deep wine'], ['#8f3341', 'brick red'], ['#b24454', 'raspberry'], ['#c85f6a', 'coral rose'], ['#8e3b52', 'berry'],
  ['#9d5266', 'mauve'], ['#b56f71', 'dusty rose'], ['#d28b8a', 'peach pink'], ['#6f3541', 'plum'], ['#d3a29f', 'nude pink'],
]

export interface Styling { hair?: string; hairColor?: string; makeup?: string; lipColor?: string; outfit?: string }

const colorWord = (rows: Row[], hex: string) => rows.find(([h]) => h === hex)?.[1] ?? `the color ${hex}`

export const itemId = (i: StyleItem) => `${i.kind}.${i.category}.${i.gender}.${i.key}`

const byId = (id: string | undefined) => CATALOG.find((i) => itemId(i) === id)

const FULL_BODY = 'Keep the complete full-body framing of the input image from the top of the head to the feet; do not crop it into a portrait.'

export function stylingSteps(s: Styling): string[] {
  const parts: string[] = []
  const hair = byId(s.hair)
  if (hair) parts.push(`Change the hairstyle to ${hair.prompt}.`)
  if (s.hairColor) parts.push(`Change only the hair color to ${colorWord(HAIR_COLORS, s.hairColor)} (${s.hairColor}), keeping the hair length and texture.`)
  const makeup = byId(s.makeup)
  if (makeup) parts.push(`Apply ${makeup.prompt}.`)
  if (s.lipColor) parts.push(`Change only the lipstick color to ${colorWord(LIP_COLORS, s.lipColor)} (${s.lipColor}).`)
  const outfit = byId(s.outfit)
  if (outfit) parts.push(`Dress the person in ${outfit.prompt}, full outfit visible.`)
  return parts.map((p) => `${p} ${FULL_BODY}`)
}
