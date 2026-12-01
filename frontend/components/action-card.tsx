import { Card } from './layout';
import { ButtonLink } from './ui';

/** Dashboard shortcut: same size and shape for every role. */
export function ActionCard({ title, text, href, cta, accent, primary = false }: { title: string; text: React.ReactNode; href: string; cta: string; accent: string; primary?: boolean }) {
  return (
    <Card accent={accent} className="flex h-full flex-col">
      <h2 className="text-lg font-bold">{title}</h2>
      <p className="mt-1 flex-1 text-sm text-ink-soft">{text}</p>
      <ButtonLink href={href} variant={primary ? 'primary' : 'secondary'} className="mt-4 self-start">
        {cta}
      </ButtonLink>
    </Card>
  );
}
