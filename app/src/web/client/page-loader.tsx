import mascotUrl from '../../presentation/assets/kitia-mascot.svg?no-inline';

export function PageLoader({ label, variant = 'page' }: { label: string; variant?: 'page' | 'dialog' | 'inline' }) {
  return (
    <div className={`page-loader page-loader--${variant}`} role="status">
      <svg className="page-loader-mascot" viewBox="0 0 72 70" width={90} height={88} aria-hidden="true">
        <use href={`${mascotUrl}#tile`} y={6} />
        <use className="page-loader-sleeping-cat" href={`${mascotUrl}#sleeping`} y={6} />
        <g className="page-loader-zs" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinejoin="round">
          <path d="M48 27h7l-7 7h7" />
          <path d="M59 13h10l-10 9h10" />
        </g>
      </svg>
      <span>{label}</span>
    </div>
  );
}
