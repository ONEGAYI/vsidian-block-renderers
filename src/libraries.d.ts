declare module 'wavedrom/render-any' {
  export default function renderAny(index: number, source: object, skin: object): unknown[]
}

declare module 'wavedrom/skins/default.js' {
  const skin: object
  export default skin
}

declare module 'wavedrom/skins/dark.js' {
  const skin: object
  export default skin
}

declare module 'onml/stringify.js' {
  export default function stringify(tree: unknown[]): string
}
