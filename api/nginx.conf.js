import net from 'node:net';

if (!process.env.API_URL) {
    throw new Error('API_URL environment variable is not set');
}

const url = new URL(process.env.API_URL);

const csp = {
    'default-src': [`'self'`],
    'script-src': [`'self'`, 'blob:'],
    'img-src': [`'self'`, 'data:', 'blob:'],
    'media-src': [`'self'`, 'data:', 'blob:'],
    'font-src': [`'self'`, 'data:'],
    'worker-src': [`'self'`, 'blob:'],
    'style-src-elem': [`'self'`, `'unsafe-inline'`],
    'style-src-attr': [`'unsafe-inline'`],
    'connect-src': [`'self'`],
    'form-action': [`'self'`],
    'base-uri': [`'self'`]
}

// Additional CSP sources can be appended to any directive above via CSV
// environment variables: NGINX_CSP_IMG_SRC='https://tiles.example.com,data:'
const cspenv = new Map(Object.keys(csp).map((key) => {
    return [`NGINX_CSP_${key.toUpperCase().replace(/-/g, '_')}`, key];
}));

for (const [name, value] of Object.entries(process.env)) {
    if (!name.startsWith('NGINX_CSP_')) continue;

    const key = cspenv.get(name);
    if (!key) throw new Error(`Unknown CSP environment variable: ${name} - Supported: ${Array.from(cspenv.keys()).join(', ')}`);

    for (const source of value.split(',').map((s) => s.trim()).filter((s) => s.length)) {
        if (!/^[A-Za-z0-9.:/*_'~%+-]+$/.test(source)) {
            throw new Error(`Invalid CSP source "${source}" in ${name}`);
        }

        csp[key].push(source);
    }
}

let cspstr = '';
if (url.hostname === 'localhost') {
    // CSP is disabled when running on localhost
    cspstr = '';
} else {
    const isIP = net.isIP(url.hostname) || net.isIPv6(url.hostname)
    // FQDN: Check if API_URL is something.example.com vs example.com
    const isSub = process.env.API_URL.match(/.*\.*\..*?\..*?$/)

    cspstr = `add_header 'Content-Security-Policy' "`
    for (const [key, value] of Object.entries(csp)) {
        console.error(key, value);

        if (cspstr.endsWith(';')) cspstr += ' ';
        cspstr += `${key} ${value.join(' ')}`

        if (['img-src', 'media-src', 'connect-src', 'default-src', 'script-src'].includes(key)) {
            if (isIP) {
                cspstr += ` ${url.hostname}:*`;
            } else if (isSub) {
                cspstr += ` ${url.hostname}:* *.${url.hostname.replace(/^.*?\./, '')}:*`
            } else {
                cspstr += ` ${url.hostname}:*`
            }
        }

        cspstr += ';';
    }

    if (url.protocol === 'https:') {
        cspstr += `upgrade-insecure-requests;" always;`;
    } else {
        cspstr += `" always;`;
    }
}

let sts = '';
if (url.protocol === 'https:') {
    // Production use should always use HSTS but in dev/testing mode we disable it
    sts = `add_header 'Strict-Transport-Security' 'max-age=31536000; includeSubDomains; preload' always;`;
}

console.log(`
user nginx;
worker_processes auto;
error_log /var/log/nginx/error.log warn;
pid /run/nginx.pid;

events {
    worker_connections 1024;
}

http {
    include /etc/nginx/mime.types;
    default_type application/octet-stream;

    map $request_uri $log_uri {
        "~*^(?<log_path>[^?]*)\\?(.*&)?token=" "$log_path?[REDACTED]";
        default $request_uri;
    }

    map $http_referer $log_referer {
        "~*^(?<log_referer_path>[^?]*)\\?(.*&)?token=" "$log_referer_path?[REDACTED]";
        default $http_referer;
    }

    log_format main '$remote_addr - $remote_user [$time_local] "$request_method $log_uri $server_protocol" '
        '$status $body_bytes_sent "$log_referer" '
        '"$http_user_agent" "$http_x_forwarded_for"';

    access_log  /var/log/nginx/access.log  main;

    # The API returns uncompressed JSON (a long overlay list is over 100 KB, about 12% of that gzipped) and mobile
    # clients are often on slow links. Tiles, images, archives and WebSocket traffic are left out
    gzip on;
    gzip_vary on;
    gzip_proxied any;
    gzip_comp_level 5;
    gzip_min_length 256;
    gzip_types application/json application/geo+json application/javascript application/xml image/svg+xml text/css text/plain text/xml;

    server {
        listen 5000;
        listen [::]:5000;
        absolute_redirect off;

        client_max_body_size 5G;

        server_tokens off;

        add_header 'X-Content-Type-Options' 'nosniff' always;
        add_header 'X-Frame-Options' 'DENY' always;
        add_header 'Referrer-Policy' 'strict-origin-when-cross-origin' always;
        add_header 'Permissions-Policy' 'fullscreen=(self), geolocation=(self), clipboard-read=(self), clipboard-write=(self)' always;
        ${cspstr}
        ${sts}

        location = / {
            if ($request_uri ~ ^/(.*)\.html) {
                return 302 /$1;
            }

            add_header 'X-Content-Type-Options' 'nosniff' always;
            add_header 'X-Frame-Options' 'DENY' always;
            add_header 'Referrer-Policy' 'strict-origin-when-cross-origin' always;
            add_header 'Permissions-Policy' 'fullscreen=(self), geolocation=(self), clipboard-read=(self), clipboard-write=(self)' always;
            ${cspstr}
            ${sts}

            add_header 'Cache-Control' 'no-store, no-cache, must-revalidate' always;
            add_header 'Expires' 0 always;
            add_header 'Pragma' 'no-cache' always;

            alias /home/etl/app/dist/;
            try_files /index.html =404;
        }

        location /admin {
            if ($request_uri ~ ^/(.*)\.html) {
                return 302 /$1;
            }

            add_header 'X-Content-Type-Options' 'nosniff' always;
            add_header 'X-Frame-Options' 'DENY' always;
            add_header 'Referrer-Policy' 'strict-origin-when-cross-origin' always;
            add_header 'Permissions-Policy' 'fullscreen=(self), geolocation=(self), clipboard-read=(self), clipboard-write=(self)' always;
            ${cspstr}
            ${sts}

            add_header 'Cache-Control' 'no-store, no-cache, must-revalidate' always;
            add_header 'Expires' 0 always;
            add_header 'Pragma' 'no-cache' always;

            alias /home/etl/app/dist/;
            try_files /admin.html =404;
        }

        location /connection {
            if ($request_uri ~ ^/(.*)\.html) {
                return 302 /$1;
            }

            add_header 'X-Content-Type-Options' 'nosniff' always;
            add_header 'X-Frame-Options' 'DENY' always;
            add_header 'Referrer-Policy' 'strict-origin-when-cross-origin' always;
            add_header 'Permissions-Policy' 'fullscreen=(self), geolocation=(self), clipboard-read=(self), clipboard-write=(self)' always;
            ${cspstr}
            ${sts}

            add_header 'Cache-Control' 'no-store, no-cache, must-revalidate' always;
            add_header 'Expires' 0 always;
            add_header 'Pragma' 'no-cache' always;

            alias /home/etl/app/dist/;
            try_files /connection.html =404;
        }

        location /forms {
            if ($request_uri ~ ^/(.*)\.html) {
                return 302 /$1;
            }

            add_header 'X-Content-Type-Options' 'nosniff' always;
            add_header 'X-Frame-Options' 'DENY' always;
            add_header 'Referrer-Policy' 'strict-origin-when-cross-origin' always;
            add_header 'Permissions-Policy' 'fullscreen=(self), geolocation=(self), clipboard-read=(self), clipboard-write=(self)' always;
            ${cspstr}
            ${sts}

            add_header 'Cache-Control' 'no-store, no-cache, must-revalidate' always;
            add_header 'Expires' 0 always;
            add_header 'Pragma' 'no-cache' always;

            alias /home/etl/app/dist/;
            try_files /forms.html =404;
        }

        location /assets/ {
            alias /home/etl/app/dist/assets/;

            add_header 'X-Content-Type-Options' 'nosniff' always;
            add_header 'X-Frame-Options' 'DENY' always;
            add_header 'Referrer-Policy' 'strict-origin-when-cross-origin' always;
            add_header 'Permissions-Policy' 'fullscreen=(self), geolocation=(self), clipboard-read=(self), clipboard-write=(self)' always;
            ${cspstr}
            ${sts}

            add_header 'Cache-Control' 'public, max-age=31536000, immutable';

            try_files $uri @asset_missing;
        }

        location @asset_missing {
            add_header 'X-Content-Type-Options' 'nosniff' always;
            add_header 'Cache-Control' 'no-store' always;

            return 404;
        }

        location / {
            if ($request_uri ~ ^/(.*)\.html) {
                return 302 /$1;
            }

            add_header 'X-Content-Type-Options' 'nosniff' always;
            add_header 'X-Frame-Options' 'DENY' always;
            add_header 'Referrer-Policy' 'strict-origin-when-cross-origin' always;
            add_header 'Permissions-Policy' 'fullscreen=(self), geolocation=(self), clipboard-read=(self), clipboard-write=(self)' always;
            ${cspstr}
            ${sts}

            add_header 'Cache-Control' 'no-store, no-cache, must-revalidate' always;
            add_header 'Expires' 0 always;
            add_header 'Pragma' 'no-cache' always;

            alias /home/etl/app/dist/;
            try_files $uri $uri.html $uri/ /index.html;
        }

        location /icons/ {
            alias /home/etl/api/icons/;
            autoindex on;
        }

        location ~ ^/api(?:/(.*))?$ {
            proxy_pass http://127.0.0.1:5001;
            proxy_http_version 1.1;
            proxy_set_header Upgrade $http_upgrade;
            proxy_set_header Connection "Upgrade";
            proxy_set_header Host $host;
            proxy_set_header X-Real-IP $remote_addr;
            proxy_set_header Host $host;
            proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
            proxy_read_timeout 600s;
            proxy_send_timeout 600s;
            client_body_timeout 600s;
        }

    }
}
`)
