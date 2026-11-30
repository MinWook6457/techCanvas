import rss from '@astrojs/rss';
import type { APIRoute } from 'astro';
import { categoryOf } from '../lib/categories';
import { getPosts } from '../lib/posts';
import { SITE_DESCRIPTION, SITE_NAME, SITE_TAGLINE, absoluteUrl } from '../lib/seo';

/** 공개된 글 전체를 담은 RSS 피드. /rss.xml */
export const GET: APIRoute = async () => {
  const posts = await getPosts();
  return rss({
    title: `${SITE_NAME} · ${SITE_TAGLINE}`,
    description: SITE_DESCRIPTION,
    // 배포 경로(/techCanvas)까지 포함한 홈 주소
    site: absoluteUrl('/'),
    items: posts.map((post) => ({
      title: post.data.title,
      description: post.data.description,
      pubDate: post.data.date,
      link: absoluteUrl(`/posts/${post.id}/`),
      categories: [categoryOf(post.data.category).name, ...post.data.tags],
    })),
    customData: '<language>ko-KR</language>',
  });
};
