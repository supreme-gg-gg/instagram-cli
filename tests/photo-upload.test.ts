/* eslint-disable @typescript-eslint/no-unsafe-call */
/* eslint-disable @typescript-eslint/no-unsafe-return */

import {Buffer} from 'node:buffer';
import test from 'ava';
import {Jimp} from 'jimp';
import {IgResponseError, type IgApiClient} from 'instagram-private-api';
import {
	sendUploadedPhoto,
	toJpeg,
	uploadPhoto,
} from '../source/utils/photo-upload.js';

type Request = {
	url: string;
	body?: Uint8Array;
	form?: Record<string, string>;
	headers?: Record<string, unknown>;
};

/** A client that keeps what it is asked, and gives these answers */
const makeClient = (answers: {upload?: unknown; send?: unknown}) => {
	const requests: Request[] = [];
	const ig = {
		state: {
			authorization: 'Bearer test',
			appUserAgent: 'Instagram',
			language: 'en_US',
			cookieUserId: '1',
			deviceId: 'android-1',
			uuid: 'uuid',
		},
		request: {
			async faultTolerantRequest(options: Request) {
				requests.push(options);
				return answers.upload;
			},
			async send(options: Request) {
				requests.push(options);
				if (answers.send instanceof Error) throw answers.send;
				return {body: answers.send};
			},
		},
	} as unknown as IgApiClient;
	return {ig, requests};
};

const makePng = async (width: number, height: number): Promise<Uint8Array> =>
	new Jimp({width, height, color: 0}).getBuffer('image/png');

test('a picture becomes a JPEG, white where it was transparent', async t => {
	const jpeg = await toJpeg(await makePng(20, 10));
	const image = await Jimp.read(Buffer.from(jpeg));
	t.is(image.mime, 'image/jpeg');
	t.deepEqual([image.width, image.height], [20, 10]);
	t.is(image.getPixelColor(5, 5), 0xff_ff_ff_ff);
});

test('a large picture is made smaller', async t => {
	const jpeg = await toJpeg(await makePng(4096, 1024));
	const {width, height} = await Jimp.read(Buffer.from(jpeg));
	t.deepEqual([width, height], [2048, 512]);
});

test('a picture that cannot be read says what to do', async t => {
	const webp = Buffer.from('RIFF\u0004\0\0\0WEBPVP8 ');
	await t.throwsAsync(toJpeg(webp), {
		message: 'This picture cannot be read: convert it to JPEG or PNG',
	});
});

test('a photo is uploaded, then sent to the chat', async t => {
	const {ig, requests} = makeClient({
		upload: {statusCode: 200, body: {media_id: '900719925474099312'}},
		send: {payload: {item_id: 'item'}},
	});
	const jpeg = Buffer.from('photo');
	const mediaId = await uploadPhoto(ig, jpeg);
	t.is(mediaId, '900719925474099312');
	t.is(await sendUploadedPhoto(ig, '42', mediaId), 'item');

	const [upload, send] = requests;
	t.true(
		upload!.url.startsWith('https://rupload.facebook.com/messenger_image/'),
	);
	t.deepEqual(upload!.body, jpeg);
	t.is(upload!.headers!['X-Entity-Length'], jpeg.byteLength);
	t.true(send!.url.endsWith('/broadcast/photo_attachment/'));
	t.is(send!.form!['thread_ids'], '[42]');
	t.is(send!.form!['attachment_fbid'], mediaId);
});

test('a photo that is refused is an error', async t => {
	const refused = makeClient({upload: {statusCode: 400, body: '<html>'}});
	await t.throwsAsync(uploadPhoto(refused.ig, Buffer.from('photo')), {
		message: 'Instagram did not accept the photo (400)',
	});
});

test('a photo without a clear answer may have been sent', async t => {
	const send = async (answer: unknown) => {
		const {ig} = makeClient({send: answer});
		await sendUploadedPhoto(ig, '42', '1');
	};

	await t.throwsAsync(send({status: 'ok'}), {message: /check the chat/});
	await t.throwsAsync(send(new Error('socket hang up')), {
		message: /check the chat/,
	});

	const makeError = (statusCode: number) =>
		new IgResponseError({
			request: {method: 'POST', uri: {path: '/'}},
			body: {},
			statusCode,
		} as unknown as ConstructorParameters<typeof IgResponseError>[0]);
	const refusal = makeError(400);
	await t.throwsAsync(send(refusal), {is: refusal});
	// The server gave up halfway: the photo may be there
	for (const statusCode of [408, 502, 504]) {
		// eslint-disable-next-line no-await-in-loop -- one after the other
		await t.throwsAsync(send(makeError(statusCode)), {
			message: /check the chat/,
		});
	}
});
