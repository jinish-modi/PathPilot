import Link from 'next/link';
import { Page } from '@/components/page-shell';
import { buttonStyles } from '@/components/ui/button';

export default function NotFound() {
  return (
    <Page>
      <div className="py-16 text-center">
        <h1 className="text-2xl font-bold">Page not found</h1>
        <p className="mt-2 text-slate-600">That page does not exist, or it is not yours to see.</p>
        <Link href="/" className={`${buttonStyles()} mt-6`}>Go home</Link>
      </div>
    </Page>
  );
}
