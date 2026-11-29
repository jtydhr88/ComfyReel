const FILES = import.meta.glob<Record<string, string>>(['./*/en.json', '../actionkit/locales/en.json'], { eager: true, import: 'default' })

export default Object.assign({}, ...Object.values(FILES)) as Record<string, string>
