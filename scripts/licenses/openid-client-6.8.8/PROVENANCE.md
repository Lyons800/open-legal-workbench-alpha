# OpenID client patch attribution

The [local patch](../../../patches/openid-client@6.8.8.patch) changes two optional TypeScript
declarations in `openid-client` 6.8.8 for strict optional property types. It includes upstream
declaration context. The patch changes no runtime behavior.

[LICENSE.txt](LICENSE.txt) is an unmodified copy of `LICENSE.md` from the installed
[6.8.8 npm package](https://registry.npmjs.org/openid-client/6.8.8). Its SHA-256 digest is
`14c5cc0dc21f44add6d88a5621c65813d40bf382550c978430096db3df0cf68c`. The patch SHA-256 digest is
`cb528ca03ffc8ed4d857a71e90f6141e1ccc01f6c4ebe8b7fecab42d680d4f9c`.

Keep the MIT notice with the patch and the installed package notice with the server release. Retire
this patch when the unpatched dependency passes the same strict build.
