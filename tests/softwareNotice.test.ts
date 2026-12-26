import { describe, expect, it } from 'vitest';
import { drawsInSoftware, softwareNotice } from '../src/ui/menu/softwareNotice';

describe('message about missing hardware acceleration', () => {
  it('knows software drawing by name', () => {
    for (const n of ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)', 'llvmpipe (LLVM 19.1, 256 bits)', 'ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11)', 'Software Adapter']) expect(drawsInSoftware(n), n).toBe(true);
    for (const n of ['ANGLE (Intel, Mesa Intel(R) Graphics (ADL-N), OpenGL ES 3.2)', 'NVIDIA GeForce GTX 980', 'Apple M1', 'Mali-G78']) expect(drawsInSoftware(n), n).toBe(false);
  });
  it('does not appear with a graphics chip or under a test script', () => {
    expect(softwareNotice('Apple M1', false, null)).toBeNull();
    expect(softwareNotice('SwiftShader', true, null)).toBeNull();
  });
});
