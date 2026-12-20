<?php

declare(strict_types=1);

namespace GradePilot\Backend\Http;

interface HttpTransport
{
    /**
     * @param array<string, string> $headers
     * @param array<string, mixed>|null $json
     */
    public function send(string $method, string $url, array $headers, ?array $json = null): HttpResponse;
}
