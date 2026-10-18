const files = import.meta.glob('../assets/poses/*.png', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>

export function poseUrl(image: string, phase: 'start' | 'end'): string | undefined {
  return files[`../assets/poses/${image}_${phase}.png`]
}
