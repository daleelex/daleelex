import { PrismaClient } from '@prisma/client';
import { dependencies, serviceDocs, services, teams } from './baseCatalog.js';

const prisma = new PrismaClient();

async function main() {
  console.log('Seeding teams...');
  for (const team of teams) {
    await prisma.team.upsert({
      where: { id: team.id },
      update: team,
      create: team,
    });
  }

  console.log('Seeding services...');
  for (const { links, ...service } of services) {
    await prisma.service.upsert({
      where: { id: service.id },
      update: { ...service, links: { deleteMany: {}, create: links } },
      create: { ...service, links: { create: links } },
    });
  }

  console.log('Seeding dependencies...');
  for (const [serviceId, dependsOn] of Object.entries(dependencies)) {
    await prisma.serviceDependency.deleteMany({ where: { serviceId } });
    await prisma.serviceDependency.createMany({
      data: dependsOn.map((dependsOnId) => ({ serviceId, dependsOnId })),
    });
  }

  console.log('Seeding service docs...');
  for (const doc of serviceDocs) {
    await prisma.serviceDoc.upsert({
      where: { serviceId_path: { serviceId: doc.serviceId, path: doc.path } },
      update: { title: doc.title, contentMd: doc.contentMd },
      create: doc,
    });
  }

  console.log('Done.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
