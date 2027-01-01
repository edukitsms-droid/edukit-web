import { boot, run } from '../layout.js';
import { crudPage } from '../crud.js';
run(async () => {
  const c = await boot({ page: 'subjects', title: 'Subjects', roles: ['admin', 'bursar', 'teacher'] });
  const admin = c.me.role === 'admin';
  await crudPage({ ...c, name: 'Subjects', tableName: 'subjects', order: ['name'], canEdit: admin, canAdd: admin, noun: 'subject', softDelete: 'subjects', exportName: 'subjects',
    cols: [{ label: 'Subject', k: 'name' }, { label: 'Code', k: 'code' }], fields: [{ k: 'name', label: 'Subject name', required: true, max: 80 }, { k: 'code', label: 'Code', max: 12 }] });
});
