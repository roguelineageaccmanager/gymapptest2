import { it, expect } from 'vitest';
import { makeUser, uniqueName, adminClient, anonClient } from './helpers.js';
import { randomUUID } from 'node:crypto';

it('progress pictures are owner/accepted-friend readable and owner-removable only', async () => {
  const owner = await makeUser(uniqueName('pho')), friend = await makeUser(uniqueName('phf')), stranger = await makeUser(uniqueName('phs'));
  try {
    const row = { id: randomUUID(), user_id: owner.id, image_data: 'data:image/jpeg;base64,YQ==', photo_date: '2026-10-26', caption: 'Week one' };
    expect((await owner.client.from('progress_photos').insert(row)).error).toBeNull();
    expect((await stranger.client.from('progress_photos').select('*').eq('id', row.id)).data).toEqual([]);
    const request = await owner.client.from('friend_requests').insert({ requester_id: owner.id, target_id: friend.id, status: 'pending' }).select('id').single();
    expect(request.error).toBeNull();
    expect((await friend.client.from('progress_photos').select('*').eq('id', row.id)).data).toEqual([]);
    expect((await friend.client.from('friend_requests').update({ status: 'accepted' }).eq('id', request.data.id)).error).toBeNull();
    expect((await friend.client.from('progress_photos').select('*').eq('id', row.id)).data).toHaveLength(1);
    expect((await friend.client.from('progress_photos').delete().eq('id', row.id).select()).data).toEqual([]);
    expect((await friend.client.from('progress_photos').insert({ ...row, id: randomUUID() })).error).not.toBeNull();
    expect((await owner.client.from('progress_photos').insert({ ...row, id: randomUUID(), image_data: 'https://invalid.example/photo' })).error).not.toBeNull();
    expect((await anonClient().from('progress_photos').select('*')).error).not.toBeNull();
    expect((await owner.client.from('friend_blocks').insert({ blocker_id: owner.id, blocked_id: friend.id })).error).toBeNull();
    expect((await friend.client.from('progress_photos').select('*').eq('id', row.id)).data).toEqual([]);
    expect((await owner.client.from('progress_photos').delete().eq('id', row.id).select()).data).toHaveLength(1);
  } finally { for (const user of [owner, friend, stranger]) await adminClient().auth.admin.deleteUser(user.id); }
});

it('collaborator invitations stay private and accepted tags do not grant photo access', async () => {
  const owner = await makeUser(uniqueName('tagowner'));
  const invited = await makeUser(uniqueName('tagfriend'));
  const viewer = await makeUser(uniqueName('tagviewer'));
  const photoId = randomUUID();
  const tags = user => user.client.from('progress_collaborators');
  const readTags = user => tags(user).select('photo_id,accepted').eq('photo_id', photoId);
  async function befriend(user) {
    const { data, error } = await owner.client.from('friend_requests')
      .insert({ requester_id: owner.id, target_id: user.id, status: 'pending' }).select('id').single();
    expect(error).toBeNull();
    expect((await user.client.from('friend_requests').update({ status: 'accepted' }).eq('id', data.id)).error).toBeNull();
  }
  try {
    expect((await owner.client.from('progress_photos').insert({
      id: photoId, user_id: owner.id, image_data: 'data:image/jpeg;base64,YQ==', photo_date: '2026-10-26',
    })).error).toBeNull();
    const invitation = { photo_id: photoId, owner_id: owner.id, invited_id: invited.id };
    expect((await tags(owner).insert(invitation)).error).not.toBeNull();
    await befriend(invited);
    await befriend(viewer);
    expect((await tags(viewer).insert(invitation)).error).not.toBeNull();
    expect((await tags(owner).insert(invitation)).error).toBeNull();
    expect(await readTags(invited)).toMatchObject({ error: null, data: [{ photo_id: photoId, accepted: false }] });
    expect(await readTags(viewer)).toMatchObject({ error: null, data: [] });
    expect((await tags(owner).update({ accepted: true }).eq('photo_id', photoId).select()).data).toEqual([]);
    expect(await tags(invited).update({ accepted: true }).eq('photo_id', photoId).select('accepted'))
      .toMatchObject({ error: null, data: [{ accepted: true }] });
    expect(await readTags(viewer)).toMatchObject({ error: null, data: [] });
    expect((await invited.client.from('profiles').update({ public_profile: true }).eq('id', invited.id)).error).toBeNull();
    expect(await readTags(viewer)).toMatchObject({ error: null, data: [{ photo_id: photoId, accepted: true }] });
    expect((await invited.client.from('friend_blocks').insert({ blocker_id: invited.id, blocked_id: viewer.id })).error).toBeNull();
    expect(await readTags(viewer)).toMatchObject({ error: null, data: [] });
    expect((await owner.client.from('friend_blocks').insert({ blocker_id: owner.id, blocked_id: invited.id })).error).toBeNull();
    expect(await readTags(invited)).toMatchObject({ error: null, data: [] });
  } finally {
    for (const user of [owner, invited, viewer]) await adminClient().auth.admin.deleteUser(user.id);
  }
});
