import type { APIRoute, GetStaticPaths } from 'astro';
import { categoryOf } from '../../lib/categories';
import { pngResponse, renderOgImage } from '../../lib/ogImage';
import { getPosts, type Post } from '../../lib/posts';

/**
 * 글마다 하나씩 만드는 링크 미리보기 그림. /og/<글 id>.png
 * 빌드할 때 한 번 그려서 정적 파일로 내보낸다. 그리는 방법은 src/lib/ogImage.ts 참고.
 */
export const getStaticPaths: GetStaticPaths = async () => {
  const posts = await getPosts();
  return posts.map((post) => ({ params: { slug: post.id }, props: { post } }));
};

export const GET: APIRoute = async ({ props }) => {
  const { post } = props as { post: Post };
  const png = await renderOgImage({
    title: post.data.title,
    label: categoryOf(post.data.category).name,
  });
  return pngResponse(png);
};
