import {Buffer} from 'node:buffer';
import {Jimp} from 'jimp';
import {IgResponseError, type IgApiClient} from 'instagram-private-api';

// Enough to read the text of a screenshot
const MAX_SIDE = 2048;
const WHITE = 0xff_ff_ff_ff;
// HTTP status: the server gave up waiting, which says nothing about the photo
const TIMED_OUT = 408;

type Response = {
	statusCode: number;
	body: unknown;
};

/** An id made as the official app does, from the time and a random part */
const makeSendingId = (): string =>
	(
		(BigInt(Date.now()) << 22n) |
		BigInt(Math.floor(Math.random() * 4_194_304))
	).toString();

async function readImage(file: Uint8Array) {
	try {
		return await Jimp.read(Buffer.from(file));
	} catch (error) {
		// Such as WebP and HEIC
		throw new Error('This picture cannot be read: convert it to JPEG or PNG', {
			cause: error,
		});
	}
}

/** Turns any picture that Jimp can read into the JPEG that Instagram expects. */
export async function toJpeg(file: Uint8Array): Promise<Uint8Array> {
	const image = await readImage(file);
	if (Math.max(image.width, image.height) > MAX_SIDE) {
		image.scaleToFit({w: MAX_SIDE, h: MAX_SIDE});
	}

	// JPEG has no transparency: without this it turns black
	const {width, height} = image;
	const page = new Jimp({width, height, color: WHITE});
	page.composite(image, 0, 0);
	return page.getBuffer('image/jpeg', {quality: 90});
}

/**
 * Uploads a photo without sending it to anyone.
 *
 * @returns the id to send it with
 */
export async function uploadPhoto(
	ig: IgApiClient,
	jpeg: Uint8Array,
): Promise<string> {
	const {state, request} = ig;
	const name = `${Date.now()}_0_${makeSendingId()}`;
	// Not `send`: this server refuses the headers that the library always adds
	const {faultTolerantRequest} = request as unknown as {
		faultTolerantRequest: (options: unknown) => Promise<Response>;
	};
	const response = await faultTolerantRequest.call(request, {
		url: `https://rupload.facebook.com/messenger_image/${name}`,
		method: 'POST',
		body: Buffer.from(jpeg),
		gzip: true,
		simple: false,
		resolveWithFullResponse: true,
		// `media_id` does not fit in a JavaScript number
		transform: (request.constructor as unknown as {requestTransform: unknown})
			.requestTransform,
		headers: {
			Authorization: state.authorization,
			'User-Agent': state.appUserAgent,
			'Accept-Language': state.language.replace('_', '-'),
			'Accept-Encoding': 'gzip',
			'IG-Intended-User-ID': state.cookieUserId,
			'IG-U-DS-User-ID': state.cookieUserId,
			'X-FB-Friendly-Name': 'undefined:media-upload',
			'Content-Type': 'application/octet-stream',
			'Content-Length': jpeg.byteLength,
			Offset: '0',
			'X-Entity-Name': name,
			'X-Entity-Length': jpeg.byteLength,
			'X-Entity-Type': 'image/jpeg',
			image_type: 'FILE_ATTACHMENT',
			'X-Instagram-Rupload-Params': '{"is_optimistic_upload":"true"}',
		},
	});
	const {media_id: mediaId} = (response.body ?? {}) as {
		media_id?: string | number;
	};
	if (response.statusCode !== 200 || !mediaId) {
		throw new Error(
			`Instagram did not accept the photo (${response.statusCode})`,
		);
	}

	return String(mediaId);
}

/** Whether Instagram answered no: any other error leaves a doubt. */
const isRefusal = (error: unknown): boolean => {
	if (!(error instanceof IgResponseError)) return false;
	const {statusCode} = error.response;
	return statusCode >= 400 && statusCode < 500 && statusCode !== TIMED_OUT;
};

/**
 * Sends a photo that was already uploaded.
 *
 * @returns the id of the message
 */
export async function sendUploadedPhoto(
	ig: IgApiClient,
	threadId: string,
	mediaId: string,
): Promise<string> {
	const {state, request} = ig;
	const sendingId = makeSendingId();
	let problem: unknown;
	try {
		const {body} = await request.send<{payload?: {item_id?: string}}>({
			url: '/api/v1/direct_v2/threads/broadcast/photo_attachment/',
			method: 'POST',
			form: {
				action: 'send_item',
				thread_ids: `[${threadId}]`,
				attachment_fbid: mediaId,
				client_context: sendingId,
				mutation_token: sendingId,
				offline_threading_id: sendingId,
				device_id: state.deviceId,
				_uuid: state.uuid,
				send_attribution: 'inbox',
				is_duplicate_attachment: 'false',
				meta_gallery_media_info: '[]',
				allow_full_aspect_ratio: 'true',
			},
		});
		const itemId = body?.payload?.item_id;
		if (itemId) return itemId;
	} catch (error) {
		if (isRefusal(error)) throw error;
		problem = error;
	}

	// Without a clear answer it may have arrived all the same
	throw new Error(
		'Instagram did not confirm the photo: check the chat before trying again',
		{cause: problem},
	);
}
