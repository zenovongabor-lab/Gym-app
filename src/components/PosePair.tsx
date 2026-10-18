import { poseUrl } from '../poses'

export function PosePair({ image, name, small = false }: { image: string; name: string; small?: boolean }) {
  return (
    <div className={small ? 'poses poses-small' : 'poses'}>
      <img src={poseUrl(image, 'start')} alt={`${name}: start position`} loading="lazy" />
      <span className="poses-arrow" aria-hidden="true">→</span>
      <img src={poseUrl(image, 'end')} alt={`${name}: end position`} loading="lazy" />
    </div>
  )
}
