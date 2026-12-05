import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/cn';

export const Spinner = ({ className }: { className?: string }) => <Loader2 aria-hidden className={cn('h-4 w-4 animate-spin', className)} />;
