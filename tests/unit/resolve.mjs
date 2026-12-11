const relative = (s) => s.startsWith('./') || s.startsWith('../') || s.startsWith('/')

export async function resolve(specifier, context, next) {
  if (relative(specifier) && !/\.[cm]?[jt]s$/.test(specifier)) {
    for (const candidate of [`${specifier}.ts`, `${specifier}/index.ts`]) {
      try {
        return await next(candidate, context)
      } catch {
        continue
      }
    }
  }
  return next(specifier, context)
}
