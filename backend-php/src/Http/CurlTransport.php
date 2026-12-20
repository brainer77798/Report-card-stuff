<?php

declare(strict_types=1);

namespace GradePilot\Backend\Http;

final class CurlTransport implements HttpTransport
{
    public function send(string $method, string $url, array $headers, ?array $json = null): HttpResponse
    {
        $handle = curl_init($url);
        if ($handle === false) {
            throw new TransportException('Could not start an HTTP request.');
        }

        $lines = ['Accept: application/json'];
        foreach ($headers as $name => $value) {
            $lines[] = $name . ': ' . $value;
        }

        $options = [
            CURLOPT_CUSTOMREQUEST => $method,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_CONNECTTIMEOUT => 5,
            CURLOPT_TIMEOUT => 20,
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_PROTOCOLS => CURLPROTO_HTTPS | CURLPROTO_HTTP,
        ];
        if ($json !== null) {
            $lines[] = 'Content-Type: application/json';
            $options[CURLOPT_POSTFIELDS] = json_encode($json, JSON_THROW_ON_ERROR);
        }
        $options[CURLOPT_HTTPHEADER] = $lines;
        curl_setopt_array($handle, $options);

        $raw = curl_exec($handle);
        if ($raw === false) {
            $error = curl_error($handle);
            if (PHP_VERSION_ID < 80500) {
                curl_close($handle);
            }
            throw new TransportException('Request failed: ' . $error);
        }

        $status = (int) curl_getinfo($handle, CURLINFO_RESPONSE_CODE);
        if (PHP_VERSION_ID < 80500) {
            curl_close($handle);
        }

        $decoded = json_decode((string) $raw, true);

        return new HttpResponse($status, is_array($decoded) ? $decoded : []);
    }
}
