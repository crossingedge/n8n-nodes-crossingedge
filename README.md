# n8n-nodes-crossingedge

Use [Crossing Edge](https://crossingedge.com) in n8n. Add and find contacts, companies and deals, log work, and start a workflow when something happens in your workspace.

## Install

In n8n, open Settings, then Community Nodes, then Install, and enter `n8n-nodes-crossingedge`.

## Credentials

1. In Crossing Edge, open Settings, then Integrations, then API, and make a key. It starts with `ce_live_`.
2. In n8n, add a Crossing Edge API credential and paste the key.

The key can do what the person who made it can do. Use a read and write key for the actions below.

## Triggers

The Crossing Edge Trigger node starts a workflow the moment something happens. Pick one:

New Contact, New Company, New Deal, Record Updated (any kind of record, or one kind), Deal Stage Changed, Deal Won, Deal Lost, New Task, Task Completed, Note Added, Email Received, Email Sent, Meeting Booked, Meeting Summary Ready, Any Event.

Every event is signed by Crossing Edge. The node checks the signature and ignores anything that does not match.

## Actions

The Crossing Edge node has these, grouped by resource:

| Resource             | Operations                                    |
| -------------------- | --------------------------------------------- |
| Contact              | Create or Update, Find (by email, then phone) |
| Company              | Create or Update, Find (by domain or name)    |
| Deal                 | Create or Update, Find (by name)              |
| Task                 | Create                                        |
| Note                 | Add                                           |
| Activity             | Log a call, meeting, email or message         |
| Conversation Message | Add a message from another app (WhatsApp, Instagram, iMessage, Direct Messages) |
| Any Action           | Run any other Crossing Edge action            |

A Find that finds nothing gives no items, like n8n's own nodes, so that branch stops. To keep going, turn on **Always Output Data** in the node's settings.

Create or Update never adds a duplicate. A deal is updated when you give its Deal ID or when exactly one deal has that name. If two deals share the name, the node asks for the Deal ID.

## Develop

    npm install
    npm test
    npm run lint
    npm run build

## License

MIT
