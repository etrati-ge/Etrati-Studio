import { useEffect } from 'react';

// The browser tab says which page this is: "Library · Etrati Studio".
export function usePageTitle(title) {
    useEffect(() => {
        document.title = title ? `${title} · Etrati Studio` : 'Etrati Studio';
    }, [title]);
}
