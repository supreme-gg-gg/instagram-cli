/* eslint-disable @typescript-eslint/no-unsafe-call */

import test from 'ava';
import {IgApiClient} from 'instagram-private-api';

// Covers patches/instagram-private-api: the library turns the check off
test('requests check the certificate of the server', async t => {
	const {request, state} = new IgApiClient();
	state.generateDevice('someone');
	let options: {strictSSL?: boolean} | undefined;
	Object.assign(request, {
		async faultTolerantRequest(sent: typeof options) {
			options = sent;
			return {headers: {}, body: {status: 'ok'}};
		},
	});
	await request.send({url: '/api/v1/test/'});
	t.true(options?.strictSSL);
});
