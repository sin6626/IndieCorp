import { House, ListOrdered } from 'lucide-react';
import { useNavigate } from 'react-router';
import { useI18n } from '../../app/runtime.tsx';
import { BrandLink, TopBar } from '../../app/TopBar.tsx';
import { Button } from '../../ui/Button.tsx';

/** 404：任何没有对应页面的地址（例如手敲的 /new）。写明页面不存在，给回首页和查看排行榜两个出口。 */
export function NotFoundScreen() {
  const { t } = useI18n();
  const navigate = useNavigate();
  return (
    <>
      <TopBar>
        <BrandLink />
      </TopBar>
      <main data-route="not-found" className="mx-auto flex max-w-180 flex-col gap-4 px-4 pt-12 pb-12 sm:px-6 sm:pt-16">
        <p className="font-mono text-meta text-ink-3">404</p>
        <h1 className="text-headline font-semibold text-ink-1 sm:text-display-sm sm:font-medium">{t('ui.notFound.title')}</h1>
        <p className="text-body text-ink-2">{t('ui.notFound.hint')}</p>
        <div className="flex flex-wrap gap-3 pt-2">
          <Button variant="primary" onClick={() => navigate('/')} className="min-w-40">
            <House aria-hidden />
            {t('ui.notFound.home')}
          </Button>
          <Button onClick={() => navigate('/leaderboard')} className="min-w-40">
            <ListOrdered aria-hidden />
            {t('ui.share.leaderboard')}
          </Button>
        </div>
      </main>
    </>
  );
}
