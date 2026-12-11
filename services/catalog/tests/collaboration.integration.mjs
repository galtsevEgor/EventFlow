import assert from 'node:assert/strict';
import test from 'node:test';
import { Y, MAX_DESCRIPTION_LENGTH } from '@eventflow/collaboration';
import { MAX_EVENT_DESCRIPTION_LENGTH, MAX_EVENT_TITLE_LENGTH } from '@eventflow/event-contracts';
import { DraftDocumentService } from '../dist/collaboration/document.service.js';
import { catalogFixture } from './fixture.mjs';

async function setup(fixture) {
  const token = await fixture.token();
  const organization = await fixture.request('/api/v1/organizations', token, 'POST', {
    name: 'Shared drafts',
  });
  assert.equal(organization.status, 201);
  const organizationId = organization.body.id;
  const draft = await fixture.request(
    `/api/v1/organizations/${organizationId}/events`,
    token,
    'POST',
    { title: 'Совместный концерт', description: 'Концерт' },
  );
  assert.equal(draft.status, 201);
  return {
    token,
    organizationId,
    eventId: draft.body.id,
    path: `/internal/collaboration/${organizationId}/${draft.body.id}`,
  };
}

test('concurrent Yjs writers merge durably, replay once and cannot be overwritten by a stale REST form', async () => {
  const f = await catalogFixture();
  try {
    const { token, organizationId, eventId, path } = await setup(f);
    const snapshot = await f.request(path, token);
    assert.equal(snapshot.status, 200);
    const a = new Y.Doc(),
      b = new Y.Doc();
    Y.applyUpdate(a, Buffer.from(snapshot.body.state, 'base64'));
    Y.applyUpdate(b, Buffer.from(snapshot.body.state, 'base64'));
    a.getText('description').insert(0, 'Живой ');
    b.getText('description').insert(7, ' вечером');
    const updates = [a, b].map((doc) => ({
      epoch: snapshot.body.epoch,
      state: Buffer.from(Y.encodeStateAsUpdate(doc)).toString('base64'),
    }));
    const replies = await Promise.all(updates.map((body) => f.request(path, token, 'POST', body)));
    assert.ok(replies.every((reply) => reply.status === 201));
    const saved = (await f.request(path, token)).body;
    assert.equal(saved.description, 'Живой Концерт вечером');
    assert.equal(saved.version, 3);
    assert.equal((await f.request(path, token, 'POST', updates[0])).body.version, 3);
    assert.equal(await f.db.draftDocument.count(), 1);
    const fresh = await new DraftDocumentService(f.db).run(
      { subject: 'test-owner', email: 'owner@eventflow.test', emailVerified: true },
      organizationId,
      eventId,
    );
    assert.equal(fresh.state, saved.state);
    assert.equal((await f.db.eventDraft.findUnique({ where: { id: eventId } })).revision, 2);
    const resource = `/api/v1/organizations/${organizationId}/events/${eventId}`;
    assert.equal(
      (
        await f.request(resource, token, 'PATCH', {
          title: 'Новое название',
          description: 'Концерт',
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await f.request(resource, token, 'PATCH', {
          title: 'Новое название',
          description: saved.description,
        })
      ).status,
      200,
    );
    const normal = await f.request(resource, token);
    assert.equal(normal.body.document, undefined);
    assert.equal(normal.body.state, undefined);
    assert.equal(normal.body.draftDocument, undefined);
    assert.equal(normal.body.collaborative, true);
    a.destroy();
    b.destroy();
  } finally {
    await f.close();
  }
});

test('document access follows current organization roles, assignments and the publication barrier', async () => {
  const f = await catalogFixture();
  try {
    const { token, organizationId, eventId, path } = await setup(f);
    assert.equal((await f.request(path)).status, 401);
    const staff = await f.token({ sub: 'staff', email: 'staff@eventflow.test' });
    assert.equal((await f.request(path, staff)).status, 404);
    await f.db.membership.create({
      data: { organizationId, userSubject: 'staff', email: 'staff@eventflow.test', role: 'STAFF' },
    });
    assert.equal((await f.request(path, staff)).status, 404);
    await f.db.staffAssignment.create({ data: { organizationId, eventId, userSubject: 'staff' } });
    const view = await f.request(path, staff);
    assert.equal(view.status, 200);
    assert.equal(view.body.canEdit, false);
    assert.equal(await f.db.draftDocument.count({ where: { eventId } }), 0);
    assert.deepEqual((await f.request(path, staff)).body, view.body);
    const edited = await f.request(
      `/api/v1/organizations/${organizationId}/events/${eventId}`,
      token,
      'PATCH',
      { title: 'Совместный концерт', description: 'Новое описание' },
    );
    assert.equal(edited.status, 200);
    const updatedView = (await f.request(path, staff)).body;
    assert.equal(updatedView.description, 'Новое описание');
    assert.notEqual(updatedView.epoch, view.body.epoch);
    assert.equal(
      (await f.request(path, staff, 'POST', { epoch: view.body.epoch, state: view.body.state }))
        .status,
      403,
    );
    await f.db.membership.update({
      where: { organizationId_userSubject: { organizationId, userSubject: 'staff' } },
      data: { role: 'MANAGER' },
    });
    const managerView = (await f.request(path, staff)).body;
    assert.deepEqual(managerView, { ...updatedView, canEdit: true });
    await f.db.membership.delete({
      where: { organizationId_userSubject: { organizationId, userSubject: 'staff' } },
    });
    assert.equal((await f.request(path, staff)).status, 404);
    await f.db.publication.create({
      data: { eventId, snapshot: {}, snapshotHash: '0'.repeat(64) },
    });
    assert.equal((await f.request(path, token)).status, 409);
    assert.equal(
      (await f.request(path, token, 'POST', { epoch: view.body.epoch, state: view.body.state }))
        .status,
      409,
    );
  } finally {
    await f.close();
  }
});

test('malformed, over-limit and foreign CRDT state rolls back without changing the canonical draft', async () => {
  const f = await catalogFixture();
  try {
    const { token, eventId, path } = await setup(f);
    const snapshot = (await f.request(path, token)).body;
    const foreign = new Y.Doc();
    foreign.getMap('prices').set('amount', 1);
    const long = new Y.Doc();
    long.getText('description').insert(0, 'x'.repeat(MAX_DESCRIPTION_LENGTH + 1));
    for (const data of [
      { epoch: snapshot.epoch, state: '/w==' },
      {
        epoch: snapshot.epoch,
        state: Buffer.from(Y.encodeStateAsUpdate(foreign)).toString('base64'),
      },
      { epoch: snapshot.epoch, state: Buffer.from(Y.encodeStateAsUpdate(long)).toString('base64') },
      { epoch: snapshot.epoch, state: snapshot.state, actor: 'forged' },
    ])
      assert.equal((await f.request(path, token, 'POST', data)).status, 422);
    assert.deepEqual((await f.request(path, token)).body, snapshot);
    assert.equal(
      (await f.db.eventDraft.findUnique({ where: { id: eventId } })).description,
      'Концерт',
    );
    foreign.destroy();
    long.destroy();
  } finally {
    await f.close();
  }
});

test('a REST draft at both field limits can open and continue editing collaboratively', async () => {
  const f = await catalogFixture();
  try {
    const { token, organizationId, eventId, path } = await setup(f);
    const resource = `/api/v1/organizations/${organizationId}/events/${eventId}`;
    const title = 'Т'.repeat(MAX_EVENT_TITLE_LENGTH);
    const description = 'Д'.repeat(MAX_EVENT_DESCRIPTION_LENGTH);
    const saved = await f.request(resource, token, 'PATCH', {
      title: ` ${title} `,
      description: ` ${description} `,
    });
    assert.equal(saved.status, 200);
    assert.equal(saved.body.title, title);
    assert.equal(saved.body.description, description);
    for (const input of [
      { title: title + 'Т', description },
      { title, description: description + 'Д' },
    ])
      assert.equal((await f.request(resource, token, 'PATCH', input)).status, 422);

    const snapshot = await f.request(path, token);
    assert.equal(snapshot.status, 200);
    assert.equal(snapshot.body.description, description);
    const editor = new Y.Doc();
    try {
      Y.applyUpdate(editor, Buffer.from(snapshot.body.state, 'base64'));
      const text = editor.getText('description');
      text.delete(0, 1);
      text.insert(0, 'Н');
      const updated = await f.request(path, token, 'POST', {
        epoch: snapshot.body.epoch,
        state: Buffer.from(Y.encodeStateAsUpdate(editor)).toString('base64'),
      });
      assert.equal(updated.status, 201);
      assert.equal(updated.body.description, 'Н' + description.slice(1));
      assert.equal((await f.request(resource, token)).body.description, updated.body.description);
    } finally {
      editor.destroy();
    }
  } finally {
    await f.close();
  }
});
