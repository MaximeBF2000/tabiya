import type { MetadataRoute } from 'next';
import { FILM, SITE } from '@/lib/site';
export default function sitemap(): MetadataRoute.Sitemap {
  return [{ url: `${SITE}/`, lastModified: '2026-12-27', changeFrequency: 'monthly', priority: 1, images: [`${SITE}/og.jpg`, `${SITE}/img/fork.webp`],
    videos: [{ title: FILM.name, description: FILM.description, thumbnail_loc: `${SITE}/img/film-poster.jpg`, content_loc: `${SITE}/media/tabiya-film.mp4`, duration: FILM.seconds, publication_date: FILM.uploadDate, family_friendly: 'yes' }] }];
}
