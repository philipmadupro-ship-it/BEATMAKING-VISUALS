#!/usr/bin/env python3
"""v28 finishing pass (FFmpeg only, stdlib only): adds the producer's own transition media on top of a rendered U2C film.

The film itself stays a pure function of time (render.mjs); this pass composites, once, in post:

  --rip FILE --rip-at S [--rip-freeze S]   a paper-rip transition (luma clip: grey paper on black). The frame at --rip-freeze
                                           (default: one frame before --rip-at) is held as a print that keeps a slow 4 % push,
                                           takes the paper's creases (overlay), and tears away to reveal the live film.
  --burn FILE --burn-at S [--burn-in F --burn-len S --burn-amt A]
                                           a film burn / light leak, re-coloured from its own luminance into the stage
                                           colour (--tint, default Rubedo magenta) and screened over the film; it fades out
                                           over its last 30 %.
  --grain FILE [--grain-amt A]             a looping grain plate (any dark VHS / film noise), made neutral grey (luma only,
                                           so colour never shifts) and grain-merged over the whole film.

Audio is copied untouched (no re-encode). Video: H.264 High, CRF 14, yuv420p, BT.709 tags, +faststart.
The media files are licensed assets: pass their paths, never copy them into this repository.

  python3 tools/finish.py --in film.mp4 --out final.mp4 --rip "04 TR.mp4" --rip-at 23.46 \\
      --burn Burn2_ColorBurn.mov --burn-at 8.97 --grain "VHS_10.mov"
"""
import argparse, json, subprocess, sys


def probe(path):
    r = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height,r_frame_rate',
                        '-of', 'json', path], capture_output=True, text=True, check=True)
    j = json.loads(r.stdout)
    v = next(s for s in j['streams'] if s['codec_type'] == 'video')
    n, d = v['r_frame_rate'].split('/')
    return float(j['format']['duration']), int(v['width']), int(v['height']), float(n) / float(d)


def hex_rgb(h):
    h = h.lstrip('#')
    return [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--in', dest='src', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--rip'); ap.add_argument('--rip-at', type=float); ap.add_argument('--rip-freeze', type=float)
    ap.add_argument('--rip-texture', type=float, default=0.55, help='how much of the paper creases print on the held frame (0..1)')
    ap.add_argument('--burn'); ap.add_argument('--burn-at', type=float); ap.add_argument('--burn-in', type=int, default=1, help='first frame of the burn clip used')
    ap.add_argument('--burn-len', type=float, default=1.2); ap.add_argument('--burn-amt', type=float, default=0.5)
    ap.add_argument('--tint', default='#ff4fae', help='colour the burn is re-lit in (default Rubedo hot magenta)')
    ap.add_argument('--grain'); ap.add_argument('--grain-amt', type=float, default=0.35)
    ap.add_argument('--crf', type=int, default=14)
    a = ap.parse_args()

    dur, W, H, fps = probe(a.src)
    ins, fc, n = ['-i', a.src], [], 1
    fc.append(f'[0:v]format=gbrp,setsar=1[v0]')
    cur = 'v0'

    if a.burn:   # the burn: luminance only, re-lit in the stage colour, screened, padded with black (screen with black = no change)
        ins += ['-i', a.burn]; r, g, b = hex_rgb(a.tint); t0 = a.burn_in / fps; fo = a.burn_len * 0.3
        fc.append(f'[{n}:v]trim=start={t0:.4f}:duration={a.burn_len:.4f},setpts=PTS-STARTPTS,fps={fps},scale={W}:{H}:flags=lanczos,format=gray,format=gbrp,'
                  f'colorchannelmixer=rr={r:.3f}:gg={g:.3f}:bb={b:.3f},fade=t=out:st={a.burn_len - fo:.4f}:d={fo:.4f},'
                  f'tpad=start_duration={a.burn_at:.4f}:stop_duration={dur:.4f}:color=black,trim=duration={dur:.4f}[bu]')
        fc.append(f'[{cur}][bu]blend=all_mode=screen:all_opacity={a.burn_amt:.3f}[v1]'); cur = 'v1'; n += 1

    if a.rip:   # the paper rip: mask = paper (luma > 24 of 255), the held print gets the paper's folds, maskedmerge over the live film
        rdur, _, _, _ = probe(a.rip); fr = a.rip_freeze if a.rip_freeze is not None else a.rip_at - 1 / fps
        ins += ['-ss', f'{fr:.4f}', '-i', a.src, '-i', a.rip]; fi, ri = n, n + 1; n += 2
        z = 0.04
        fc.append(f'[{fi}:v]trim=end_frame=1,setpts=PTS-STARTPTS,format=gbrp,loop=loop={int(rdur * fps) + 2}:size=1:start=0,fps={fps},'
                  f"scale=w='trunc({W}*(1+{z}*t/{rdur:.4f})/2)*2':h='trunc({H}*(1+{z}*t/{rdur:.4f})/2)*2':eval=frame:flags=lanczos,crop={W}:{H},setsar=1[pr]")
        fc.append(f'[{ri}:v]fps={fps},scale={W}:{H}:flags=lanczos,format=gray,split[rm][rt]')
        fc.append(f"[rm]lut=y='if(gt(val,24),255,0)',gblur=sigma=0.8,format=gbrp,tpad=start_duration={a.rip_at:.4f}:stop_duration={dur:.4f}:color=black,trim=duration={dur:.4f}[mask]")
        fc.append(f'[rt]format=gbrp[tex]')
        fc.append(f'[pr][tex]blend=all_mode=overlay:all_opacity={a.rip_texture:.3f}:shortest=1,tpad=start_duration={a.rip_at:.4f}:stop_duration={dur:.4f},trim=duration={dur:.4f}[paper]')
        fc.append(f'[{cur}][paper][mask]maskedmerge[v2]'); cur = 'v2'

    if a.grain:   # grain: the plate's own deviation around its mean, luma only (chroma neutral), grain-merged
        ins += ['-stream_loop', '-1', '-i', a.grain]
        fc.append(f'[{n}:v]trim=duration={dur:.4f},setpts=PTS-STARTPTS,fps={fps},scale={W}:{H}:flags=bicubic,format=gray,'
                  f"lut=y='clip((val-14)*3+128,0,255)',format=gbrp[gr]")
        fc.append(f'[{cur}][gr]blend=all_mode=grainmerge:all_opacity={a.grain_amt:.3f}[v3]'); cur = 'v3'; n += 1

    fc.append(f'[{cur}]format=yuv420p[vo]')
    cmd = ['ffmpeg', '-v', 'error', '-y', *ins, '-filter_complex', ';'.join(fc), '-map', '[vo]', '-map', '0:a?',
           '-c:v', 'libx264', '-preset', 'slow', '-crf', str(a.crf), '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-r', f'{fps:g}',
           '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709',
           '-c:a', 'copy', '-movflags', '+faststart', '-t', f'{dur:.4f}', a.out]
    print(' '.join(c if ' ' not in c and ';' not in c else repr(c) for c in cmd), file=sys.stderr)
    subprocess.run(cmd, check=True)


if __name__ == '__main__':
    main()
