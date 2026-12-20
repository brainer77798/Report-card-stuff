<?php

declare(strict_types=1);

namespace GradePilot\Backend\Tests;

use GradePilot\Backend\Http\HttpResponse;
use GradePilot\Backend\Http\HttpTransport;

/** Records every outgoing request and answers from a queue, so tests never touch the network. */
final class FakeTransport implements HttpTransport
{
    /** @var list<array{method: string, url: string, headers: array<string, string>, json: array<string, mixed>|null}> */
    public array $requests = [];

    /** @var list<HttpResponse|\Throwable> */
    private array $queue = [];

    public function queue(HttpResponse|\Throwable $item): void
    {
        $this->queue[] = $item;
    }

    public function send(string $method, string $url, array $headers, ?array $json = null): HttpResponse
    {
        $this->requests[] = ['method' => $method, 'url' => $url, 'headers' => $headers, 'json' => $json];
        if ($this->queue === []) {
            throw new \LogicException('No fake response left for ' . $method . ' ' . $url);
        }
        $next = array_shift($this->queue);
        if ($next instanceof \Throwable) {
            throw $next;
        }

        return $next;
    }
}
