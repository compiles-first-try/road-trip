import sys, os, time, pyarrow.fs as pfs, pyarrow.dataset as ds, pyarrow.compute as pc, pyarrow.parquet as pq
kind, theme, out = sys.argv[1], sys.argv[2], sys.argv[3]
W,S,E,N = -72.56,41.53,-72.44,41.62
fs = pfs.S3FileSystem(anonymous=True, region='us-west-2', proxy_options=os.environ['HTTPS_PROXY'], tls_ca_file_path=os.path.expanduser('~/.ccr/ca-bundle.crt'))
path=f"overturemaps-us-west-2/release/2026-12-16.0/theme={theme}/type={kind}/"
d = ds.dataset(path, filesystem=fs, format='parquet')
f = (pc.field('bbox','xmin') < E) & (pc.field('bbox','xmax') > W) & (pc.field('bbox','ymin') < N) & (pc.field('bbox','ymax') > S)
t=time.time()
tbl = d.to_table(filter=f)
print(kind, tbl.num_rows, time.time()-t)
pq.write_table(tbl, out)
