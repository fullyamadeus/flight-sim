"""Top-view silhouette of mig29a.glb (gear down) as a soft alpha texture. usage: build_shadow.py <assets dir>"""
import sys, json, struct
import numpy as np, cv2
d = sys.argv[1]; b = open(d + '/mig29a.glb', 'rb').read(); n = struct.unpack('<I', b[12:16])[0]; g = json.loads(b[20:20+n]); o = 28 + n
im = np.zeros((1024, 1024), np.uint8)
for p in g['meshes'][0]['primitives']:
    A, I = g['accessors'][p['attributes']['POSITION']], g['accessors'][p['indices']]
    P = np.frombuffer(b, np.float32, A['count'] * 3, o + g['bufferViews'][A['bufferView']]['byteOffset']).reshape(-1, 3)
    T = np.frombuffer(b, np.uint16 if I['componentType'] == 5123 else np.uint32, I['count'], o + g['bufferViews'][I['bufferView']]['byteOffset']).reshape(-1, 3)
    for t in np.round((P[:, [0, 2]] + 10) / 20 * 1024).astype(np.int32)[T]: cv2.fillConvexPoly(im, t, 255)
im = cv2.GaussianBlur(im, (0, 0), 9); im = cv2.resize(im, (256, 256), interpolation=cv2.INTER_AREA)
im[[0, -1]] = 0; im[:, [0, -1]] = 0
out = np.full((256, 256, 4), 255, np.uint8); out[..., 3] = im; cv2.imwrite(d + '/mig29a-shadow.png', out)
