import { defineRouteMiddleware } from '@astrojs/starlight/route-data';

/**
 * The browser title of a decision record's page names the record between the
 * page title and the site: "Commands return no data | TD-0010 | @tactical-ddd".
 * The page title itself carries no id (src/components/PageTitle.astro).
 */
export const onRequest = defineRouteMiddleware((context) => {
  const { entry, head, siteTitle } = context.locals.starlightRoute;
  const record = entry.data.record;
  if (!record) return;

  const title = head.find(({ tag }) => tag === 'title');
  if (title) {
    const id = record.slice(0, 'TD-0000'.length);
    title.content = `${entry.data.title} | ${id} | ${siteTitle}`;
  }
});
