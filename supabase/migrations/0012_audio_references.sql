-- Allows MP3 audio in the private `generations` bucket, for audio references of video generations.
-- Idempotent: the MIME is appended only when it is missing, and a bucket without a MIME list
-- (null means no restriction) is left as it is.
update storage.buckets
set allowed_mime_types = array_append(allowed_mime_types, 'audio/mpeg')
where id = 'generations'
  and allowed_mime_types is not null
  and not ('audio/mpeg' = any (allowed_mime_types));
