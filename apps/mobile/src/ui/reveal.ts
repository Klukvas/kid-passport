import { createContext, useContext, useEffect, useRef, type ComponentRef } from 'react';
import { type View } from 'react-native';

export type ViewRef = ComponentRef<typeof View>;

/** Provided by the screen: scrolls its content until the view is visible. */
export const RevealContext = createContext<(view: ViewRef) => void>(() => {});

/** For a message that appears below the fold, above all with a large font or the keyboard up. */
export function useReveal(message: string | null | undefined) {
  const reveal = useContext(RevealContext);
  const ref = useRef<ViewRef>(null);
  useEffect(() => {
    if (message && ref.current) reveal(ref.current);
  }, [message, reveal]);
  return ref;
}
