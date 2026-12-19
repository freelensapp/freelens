/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

// Made with openssl. The request of a kubelet client certificate, with an
// ECDSA P-256 key and no subject alternative name:
//
//   openssl req -new -key ec.key -subj "/O=system:nodes/CN=system:node:worker-1"
export const kubeletClientRequest = `-----BEGIN CERTIFICATE REQUEST-----
MIHwMIGYAgEAMDYxFTATBgNVBAoMDHN5c3RlbTpub2RlczEdMBsGA1UEAwwUc3lz
dGVtOm5vZGU6d29ya2VyLTEwWTATBgcqhkjOPQIBBggqhkjOPQMBBwNCAARc8PH9
Er+zCrNyVKHgaatk2WfI+UxBB8lzakJ3+nLH0QOvPGw6/06nw5fjppayHuaE8LIC
5FJwQ7XTToEc8CqGoAAwCgYIKoZIzj0EAwIDRwAwRAIgP9/KlljwYFsCMHxCbKzd
9SONplgdWHEbuKkshG3IEEcCIGy3o6gX1yKgli3hrinJkiE+vOWRg3Fp5WscGzqA
ohvw
-----END CERTIFICATE REQUEST-----`;

// A request with an RSA 2048 key, a subject of several attributes and every
// kind of subject alternative name the details show:
//
//   openssl req -new -newkey rsa:2048 -nodes \
//     -subj "/CN=app.example.com/O=Example Ltd/O=Developers/OU=Platform" \
//     -addext "subjectAltName=DNS:app.example.com,DNS:www.example.com,IP:10.0.0.1,IP:2001:db8::1,email:admin@example.com,URI:spiffe://example.com/app"
export const serverRequest = `-----BEGIN CERTIFICATE REQUEST-----
MIIDIjCCAgoCAQAwWDEYMBYGA1UEAwwPYXBwLmV4YW1wbGUuY29tMRQwEgYDVQQK
DAtFeGFtcGxlIEx0ZDETMBEGA1UECgwKRGV2ZWxvcGVyczERMA8GA1UECwwIUGxh
dGZvcm0wggEiMA0GCSqGSIb3DQEBAQUAA4IBDwAwggEKAoIBAQCk6/dbtdDd4PrR
SrTWV5xxLGsWpU3607ibPTe4yfM798m9H1FHSGq8BZPvfOuGVQ47hYGYb/tP4cLy
FucuxRN0O2NXk/6U3zm5UCWANt9ibmIUMCBB2p3Xn/S04Snuw7LgGmnqh+9GBjcD
DMA1mYmmdxXdWqyjWwFk3u16Lp1+wShvoWLemuHZGw+malkneObmHg2rBDCXDNCT
MSs70Dry1wr32LBwIl0Mdt4/vhPFFCYiKix1Kl+58vN2g9FeymHhqTZCTwBLrga3
7ZstNNtaWZ3OypuRsSwDDDRNGCMIgB8dH1AFcwhUMEOiUKJ7QaJeIMMC+f1qwruq
teEJwgWXAgMBAAGggYQwgYEGCSqGSIb3DQEJDjF0MHIwcAYDVR0RBGkwZ4IPYXBw
LmV4YW1wbGUuY29tgg93d3cuZXhhbXBsZS5jb22HBAoAAAGHECABDbgAAAAAAAAA
AAAAAAGBEWFkbWluQGV4YW1wbGUuY29thhhzcGlmZmU6Ly9leGFtcGxlLmNvbS9h
cHAwDQYJKoZIhvcNAQELBQADggEBACMf2O8ph2FGGlj+/Z0/wRTOiyQyZ2RCmdTI
NioEIM2DbaR2Fr67eEdAwbzwgr/XqqxteeFnuec/cL33YG1H1bldAuUptJ61rOVO
473QSrm92g3sxd9Xz3eg/Lo6/E0VRyhyHfH4jDsGtc8cefKlmboOYH/hbl04LvQP
wUHdF3s/z9vUGqkQNSZl06Cu/1RRqZKn8nhFJXPmm320HytJUzQBh13/eA946pcU
01SY0CRiHUUpPEZ1pZIyCflT85REIEaZSD4Wk5WmjhStp32NQSnUWFa4YT/vZ5NP
vZs/93cvQACpDRloMeEVxb0WWG8owqG8MHYLDuVTf6rX9rDl3GY=
-----END CERTIFICATE REQUEST-----`;
