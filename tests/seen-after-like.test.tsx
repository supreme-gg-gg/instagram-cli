/* eslint-disable @typescript-eslint/no-unsafe-call */

import React from 'react';
import test from 'ava';
import {render} from 'ink-testing-library';
import {InstagramClient} from '../source/client.js';
import {AppMock} from '../source/mocks/app.mock.js';
import {mockClient} from '../source/mocks/mock-client.js';
import type {Message, Thread} from '../source/types/instagram.js';

const delay = async (ms: number) =>
	new Promise(resolve => {
		setTimeout(resolve, ms);
	});

const text = {
	item_id: 'text',
	user_id: 2,
	timestamp: '1767171600000000',
	item_type: 'text',
	text: 'hello',
};
const like = {
	item_id: 'like',
	user_id: 2,
	timestamp: '1767171700000000',
	item_type: 'action_log',
	hide_in_thread: 1,
	action_log: {description: 'Liked a message', is_reaction_log: true},
};

test.serial(
	'a like is not a message, but it is the last thing of the chat',
	async t => {
		const client = new InstagramClient('someone');
		const {ig} = client as unknown as {
			ig: Record<string, unknown> & {state: Record<string, unknown>};
		};
		Object.defineProperty(ig.state, 'cookieUserId', {value: '1'});
		ig['feed'] = {
			directThread: () => ({
				items: async () => [like, text],
				cursor: undefined,
			}),
		};
		const {messages, lastItemId} = await client.getMessages('1');
		t.deepEqual(
			messages.map(({id}) => id),
			['text'],
		);
		t.is(lastItemId, 'like');
	},
);

test.serial('opening a chat marks the like that came last', async t => {
	const getMessages = mockClient.getMessages.bind(mockClient);
	mockClient.getMessages = async (threadId, cursor) => ({
		...(await getMessages(threadId, cursor)),
		lastItemId: 'like',
	});
	const seen = new Promise<string>(resolve => {
		mockClient.markThreadAsSeen = async (_threadId, itemId) => {
			resolve(itemId);
		};
	});

	const {stdin, unmount} = render(<AppMock view="chat" />);
	// The list takes a second to load
	const timer = setInterval(() => {
		stdin.write('\r');
	}, 300);
	t.is(await seen, 'like');
	clearInterval(timer);
	unmount();
});

test.serial('what comes after leaving a chat stays unread', async t => {
	const messages: Message[] = [];
	const thread: Thread = {
		id: 'alice',
		title: 'alice',
		users: [],
		lastActivity: new Date(),
		unread: true,
		muted: true,
	};
	mockClient.getThreads = async () => ({threads: [thread], hasMore: false});
	const seen: string[] = [];
	mockClient.markThreadAsSeen = async (_threadId, itemId) => {
		seen.push(itemId);
	};

	let load: (() => void) | undefined;
	mockClient.getMessages = async () => {
		await new Promise<void>(resolve => {
			load = resolve;
		});
		return {messages, cursor: undefined, lastItemId: 'like'};
	};

	const {stdin, lastFrame, unmount} = render(<AppMock view="chat" />);
	t.teardown(unmount);
	const waitFor = async (isThere: () => boolean) => {
		for (let turn = 0; turn < 100 && !isThere(); turn++) {
			// eslint-disable-next-line no-await-in-loop -- polling
			await delay(30);
		}

		t.true(isThere(), `Not found in:\n${String(lastFrame())}`);
		await delay(100);
	};

	const shows = (text: string) => String(lastFrame()).includes(text);
	await waitFor(() => shows('alice'));
	stdin.write('\r');
	await waitFor(() => load !== undefined);
	stdin.write('\u001B');
	await waitFor(() => shows('Enter: select'));
	mockClient.emit('message', {
		id: 'newer',
		threadId: 'alice',
		itemType: 'text',
		text: 'newer text',
		timestamp: new Date(),
		userId: '2',
		username: 'alice',
		isOutgoing: false,
	} satisfies Message);
	await waitFor(() => shows('newer text'));
	load!();
	await delay(200);
	t.true(shows('●'));
	t.deepEqual(seen, []);
});
