import { notFound } from 'next/navigation';
import { titled } from '../../../lib/metadata';

export const generateMetadata = titled('screens.notFound');

/** Sends every unknown address of a language to its localised "not found" page. */
export default function UnknownPage() {
  notFound();
}
