/* eslint-disable @typescript-eslint/no-unsafe-call */

import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import React from 'react';
import test from 'ava';
import {render} from 'ink-testing-library';
import {mockClient} from '../source/mocks/index.js';
import FileBrowser from '../source/ui/components/file-browser.js';
import PostStoryView, {
	OptionsScreen,
} from '../source/ui/views/post-story-view.js';

const noop = () => {};

async function waitFor(
	predicate: () => boolean,
	timeoutMs = 2000,
): Promise<boolean> {
	const deadline = Date.now() + timeoutMs;
	return new Promise(resolve => {
		const check = () => {
			if (predicate() || Date.now() >= deadline) {
				resolve(predicate());
			} else {
				setTimeout(check, 10);
			}
		};

		check();
	});
}

// Temporary empty directory for the "no compatible files" test
let emptyTempDir: string;

test.before(async () => {
	emptyTempDir = await fs.promises.mkdtemp(
		path.join(os.tmpdir(), 'post-story-test-'),
	);
});

test.after(async () => {
	await fs.promises.rm(emptyTempDir, {recursive: true, force: true});
});

// ── Task 1: mockClient.postStory ──────────────────────────────────────────────

test('mockClient has postStory method', t => {
	t.is(typeof mockClient.postStory, 'function');
});

test('mockClient.postStory resolves for image file path', async t => {
	await t.notThrowsAsync(async () => mockClient.postStory('/fake/image.jpg'));
});

test('mockClient.postStory resolves with closeFriends option', async t => {
	await t.notThrowsAsync(async () =>
		mockClient.postStory('/fake/image.jpg', {closeFriends: true}),
	);
});

// ── Task 2: FileBrowser ───────────────────────────────────────────────────────

test('FileBrowser renders the initial directory path', async t => {
	const {lastFrame, unmount} = render(
		<FileBrowser initialPath="/tmp" onSelect={noop} onExit={noop} />,
	);
	await waitFor(() => (lastFrame() ?? '').includes('/tmp') === true);
	t.true(lastFrame()?.includes('/tmp'), `Frame: ${lastFrame()}`);
	unmount();
});

test('FileBrowser shows empty message for directory with no compatible files', async t => {
	const {lastFrame, unmount} = render(
		<FileBrowser initialPath={emptyTempDir} onSelect={noop} onExit={noop} />,
	);
	await waitFor(
		() => (lastFrame() ?? '').includes('No compatible files') === true,
	);
	const frame = lastFrame() ?? '';
	t.true(
		frame.includes('No compatible files'),
		`Expected 'No compatible files', got: ${frame}`,
	);
	unmount();
});

test('FileBrowser calls onExit when q is pressed', async t => {
	let exited = false;
	const {stdin, lastFrame, unmount} = render(
		<FileBrowser
			initialPath="/tmp"
			onSelect={noop}
			onExit={() => {
				exited = true;
			}}
		/>,
	);
	await waitFor(() => (lastFrame() ?? '').includes('/tmp') === true);
	stdin.write('q');
	await waitFor(() => exited);
	t.true(exited, 'onExit should have been called');
	unmount();
});

// ── Task 3: PostStoryView ─────────────────────────────────────────────────────

test('PostStoryView initially renders the file browser', async t => {
	const {lastFrame, unmount} = render(<PostStoryView client={mockClient} />);
	await waitFor(() => (lastFrame() ?? '').includes(process.cwd()) === true);
	const frame = lastFrame() ?? '';
	t.true(frame.includes(process.cwd()), `Expected cwd in frame, got: ${frame}`);
	unmount();
});

test('PostStoryView renders without crashing', t => {
	const {lastFrame, unmount} = render(<PostStoryView client={mockClient} />);
	t.truthy(lastFrame());
	unmount();
});

test('OptionsScreen shows Everyone by default', t => {
	const {lastFrame, unmount} = render(
		<OptionsScreen
			closeFriends={false}
			onToggle={noop}
			onConfirm={noop}
			onBack={noop}
		/>,
	);
	const frame = lastFrame() ?? '';
	t.true(frame.includes('Everyone'), `Expected 'Everyone', got: ${frame}`);
	t.true(
		frame.includes('Close Friends'),
		`Expected 'Close Friends', got: ${frame}`,
	);
	unmount();
});

test('OptionsScreen calls onToggle when Tab is pressed', async t => {
	let toggled = false;
	const {stdin, unmount} = render(
		<OptionsScreen
			closeFriends={false}
			onToggle={() => {
				toggled = true;
			}}
			onConfirm={noop}
			onBack={noop}
		/>,
	);
	stdin.write('\t');
	await waitFor(() => toggled);
	t.true(toggled, 'Tab should trigger onToggle');
	unmount();
});

test('OptionsScreen calls onBack when b is pressed', async t => {
	let wentBack = false;
	const {stdin, unmount} = render(
		<OptionsScreen
			closeFriends={false}
			onToggle={noop}
			onConfirm={noop}
			onBack={() => {
				wentBack = true;
			}}
		/>,
	);
	stdin.write('b');
	await waitFor(() => wentBack);
	t.true(wentBack, 'b should trigger onBack');
	unmount();
});

test('OptionsScreen calls onConfirm when Enter is pressed', async t => {
	let confirmed = false;
	const {stdin, unmount} = render(
		<OptionsScreen
			closeFriends={false}
			onToggle={noop}
			onConfirm={() => {
				confirmed = true;
			}}
			onBack={noop}
		/>,
	);
	stdin.write('\r');
	await waitFor(() => confirmed);
	t.true(confirmed, 'Enter should trigger onConfirm');
	unmount();
});
