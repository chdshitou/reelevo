import { fetchPosterSrc } from '../browser/poster-gateway';

let observer: IntersectionObserver | undefined;

export function bindMediaImages(root: HTMLElement): void {
  observer?.disconnect();
  const load = async (image: HTMLImageElement): Promise<void> => {
    if (image.dataset.imageBound) return;
    image.dataset.imageBound = '1';
    const sources = [...new Set([image.dataset.mediaSrc, image.dataset.fallback].filter((url): url is string => !!url))];
    let index = 0;
    const next = async (): Promise<void> => {
      const url = sources[index++];
      if (!url) {
        image.remove();
        return;
      }
      const proxied = await fetchPosterSrc(url);
      if (!image.isConnected) return;
      image.src = proxied ?? url;
    };
    image.addEventListener('error', () => { void next(); });
    await next();
  };
  if (typeof IntersectionObserver !== 'undefined') {
    observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        observer?.unobserve(entry.target);
        void load(entry.target as HTMLImageElement);
      }
    }, { rootMargin: '240px' });
  }
  for (const image of root.querySelectorAll<HTMLImageElement>('img[data-media-src]')) {
    if (observer) observer.observe(image);
    else void load(image);
  }
}
