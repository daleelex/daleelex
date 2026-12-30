import type { Service } from '@daleelex/shared';

// GitHub answers with an error page somewhere past 7,000 characters.
const MAX_URL_LENGTH = 6000;

/**
 * The catalog-info.yaml that describes a service exactly as the catalogue has
 * it now. Once ingested, the file replaces every one of these fields, so
 * leaving one out here would erase it.
 */
export function catalogFile(service: Service): string {
  const lines = [
    'apiVersion: daleelex.io/v1',
    'kind: Service',
    'metadata:',
    `  id: ${scalar(service.id)}`,
    `  name: ${scalar(service.name)}`,
  ];
  if (service.description) lines.push(`  description: ${scalar(service.description)}`);

  lines.push(
    'spec:',
    `  type: ${service.type}`,
    `  tier: ${service.tier}`,
    `  lifecycle: ${service.lifecycle}`,
  );
  if (service.ownerTeamId) lines.push(`  owner: ${scalar(service.ownerTeamId)}`);
  if (service.language) lines.push(`  language: ${scalar(service.language)}`);
  if (service.repository) lines.push(`  repository: ${scalar(service.repository)}`);
  if (service.sloTarget || service.sloWindow) {
    lines.push('  slo:');
    if (service.sloTarget) lines.push(`    target: ${scalar(service.sloTarget)}`);
    if (service.sloWindow) lines.push(`    window: ${scalar(service.sloWindow)}`);
  }
  if (service.tags.length > 0) {
    lines.push('  tags:', ...service.tags.map((tag) => `    - ${scalar(tag)}`));
  }
  if (service.links.length > 0) {
    lines.push('  links:');
    for (const link of service.links) {
      lines.push(`    - url: ${scalar(link.url)}`);
      if (link.title) lines.push(`      title: ${scalar(link.title)}`);
      lines.push(`      type: ${link.type}`);
    }
  }
  if (service.dependencies.length > 0) {
    lines.push('  dependencies:', ...service.dependencies.map((id) => `    - ${scalar(id)}`));
  }

  return `${lines.join('\n')}\n`;
}

/** GitHub's new-file page for the repository, filled in unless the file is too long for a link. */
export function newCatalogFileLink(
  repository: string,
  content: string,
): { url: string; prefilled: boolean } {
  const path = repository.split('/').map(encodeURIComponent).join('/');
  const empty = `https://github.com/${path}/new/HEAD?filename=catalog-info.yaml`;
  const url = `${empty}&value=${encodeURIComponent(content)}`;
  return url.length <= MAX_URL_LENGTH ? { url, prefilled: true } : { url: empty, prefilled: false };
}

/**
 * Plain where that is certain to read back as the same text, otherwise quoted.
 * A JSON string is also a valid YAML one.
 */
function scalar(text: string) {
  const plain = /^[A-Za-z](?:[A-Za-z0-9 ._/-]*[A-Za-z0-9])?$/.test(text);
  const keyword = /^(?:true|false|null|yes|no|on|off|y|n)$/i.test(text);
  return plain && !keyword ? text : JSON.stringify(text);
}
